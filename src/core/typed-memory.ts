/**
 * What you have typed on this page and not yet submitted: the disguises of every version of every
 * field's value, grouped by form so pressing Submit releases one form and not the others. It lives
 * only in the page's memory and is gone when the page is.
 */
import {
  type DetailKind,
  type Disguise,
  type DisguiseHow,
  disguisesOf,
  rareDisguisesOf,
} from "./disguises.ts";

/** Most disguises kept for one field; the oldest go first. */
export const MOST_DISGUISES_PER_FIELD = 150;

/** Most fields remembered at once, so a page with endless fields can't fill the memory. */
export const MOST_FIELDS = 100;

/** Most characters of one window of a request that are searched at once. */
export const MOST_CHARACTERS_SEARCHED = 256 * 1024;

/** Characters shared by adjacent search windows so a value on a boundary is never split. */
export const WINDOW_OVERLAP_CHARACTERS = 4 * 1024;

/** Most leading windows searched before also checking the tail of a very large request. */
export const MOST_WINDOWS_SEARCHED = 4;

/** Split a request piece into overlapping windows plus its tail so padding cannot hide a value. */
export function searchWindowsOf(piece: string): string[] {
  if (piece.length <= MOST_CHARACTERS_SEARCHED) {
    return [piece];
  }
  const stride = MOST_CHARACTERS_SEARCHED - WINDOW_OVERLAP_CHARACTERS;
  const windows: string[] = [];
  let lastEnd = 0;
  for (let windowIndex = 0; windowIndex < MOST_WINDOWS_SEARCHED; windowIndex += 1) {
    const start = windowIndex * stride;
    if (start >= piece.length) {
      break;
    }
    const end = Math.min(start + MOST_CHARACTERS_SEARCHED, piece.length);
    windows.push(piece.slice(start, end));
    lastEnd = end;
    if (end >= piece.length) {
      break;
    }
  }
  if (lastEnd < piece.length) {
    windows.push(piece.slice(-MOST_CHARACTERS_SEARCHED));
  }
  return windows;
}

/** A typed value found inside a request. */
export interface FoundValue {
  readonly kind: DetailKind;
  readonly how: DisguiseHow;
}

/** One field's unsent typing. */
interface FieldMemory {
  readonly formKey: string;
  kind: DetailKind;
  /** The disguises to look for, by their text, oldest first. */
  readonly disguises: Map<string, Disguise>;
}

/**
 * Decode a request's text for matching: lowercased, with `+` as a space and percent escapes
 * decoded twice, since some trackers encode twice. Malformed escapes are left as they are.
 */
export function decodedForMatching(text: string): string {
  let decoded = text.slice(0, MOST_CHARACTERS_SEARCHED);
  for (let round = 0; round < 2; round += 1) {
    const spaced = decoded.replace(/\+/g, " ");
    try {
      decoded = decodeURIComponent(spaced);
    } catch {
      decoded = spaced.replace(/%([0-9a-f]{2})/gi, (sequence, hex: string) => {
        const code = Number.parseInt(hex, 16);
        return code < 0x80 ? String.fromCharCode(code) : sequence;
      });
    }
  }
  return decoded.toLowerCase();
}

/** Most characters of Base64 that are unwrapped in one request. */
const MOST_BASE64_UNWRAPPED = 64 * 1024;

/** How many layers of Base64 are unwrapped. */
const MOST_BASE64_LAYERS = 2;

/** The texts packed as Base64 inside a text, and inside those, layer by layer. */
function unwrappedBase64(text: string): string[] {
  const unwrapped: string[] = [];
  let layer = text;
  for (let depth = 0; depth < MOST_BASE64_LAYERS; depth += 1) {
    const packed = layer.slice(0, MOST_BASE64_UNWRAPPED).match(/[A-Za-z0-9+/_-]{16,}/g) ?? [];
    layer = packed
      .map((run) => {
        try {
          // A run may be cut by its padding: whole groups of four always decode.
          const whole = run.length % 4 === 1 ? run.slice(0, -1) : run;
          return atob(whole.replace(/-/g, "+").replace(/_/g, "/"));
        } catch {
          return "";
        }
      })
      .filter((made) => /^[\t\n\r\x20-\x7e]+$/.test(made))
      .join("\n");
    if (layer === "") {
      break;
    }
    unwrapped.push(layer);
  }
  return unwrapped;
}

/** Undo how scripts write characters as codes: `\\u0040`, `\\x40`, `&#64;` and `&#x40;`. */
function withoutCharacterCodes(text: string): string {
  return text.replace(
    /\\u([0-9a-f]{4})|\\x([0-9a-f]{2})|&#x([0-9a-f]{1,4});|&#(\d{1,5});/gi,
    (_code, unicode?: string, hex?: string, entityHex?: string, entity?: string) =>
      String.fromCharCode(
        entity === undefined
          ? Number.parseInt(unicode ?? hex ?? entityHex ?? "", 16)
          : Number(entity),
      ),
  );
}

/** Every reading of one search window of a request, lowercased. */
function readingsOfWindow(windowText: string): string[] {
  // Two bytes a character leave a zero beside every letter.
  const text = windowText.slice(0, MOST_CHARACTERS_SEARCHED).replaceAll("\0", "");
  const decoded = decodedForMatching(text);
  return [
    text.toLowerCase(),
    decoded,
    withoutCharacterCodes(decoded),
    ...unwrappedBase64(text).map(decodedForMatching),
  ];
}

/** Every reading of a piece of a request across its searched windows, lowercased. */
function readingsOf(piece: string): string[] {
  return searchWindowsOf(piece).flatMap(readingsOfWindow);
}

/** A character that can sit inside a value, so a match beside one is only part of a longer value. */
const INSIDE_A_VALUE = /[\p{L}\p{N}\p{M}_.@%+-]/u;

/** What follows a parameter's or a JSON object's name, rather than its value. */
const AFTER_A_NAME = /^(?:=|\\*["']\s*:)/;

/**
 * Whether a text holds another as a whole value: with nothing of a longer word or sentence on
 * either side, and not as the name of a field. `p=pass&` and `"pass"` do; `passenger`, `pass=1`
 * and `"pass":1` don't. A Base64 value may end in `=`, so names are only told apart for others.
 */
function includesWholeValue(haystack: string, text: string, how: DisguiseHow): boolean {
  for (let found = haystack.indexOf(text); found >= 0; found = haystack.indexOf(text, found + 1)) {
    let start = found;
    let end = found + text.length;
    // The spaces around a value half typed belong to it.
    while (haystack.charAt(start - 1) === " ") {
      start -= 1;
    }
    while (haystack.charAt(end) === " ") {
      end += 1;
    }
    if (
      !INSIDE_A_VALUE.test(haystack.charAt(start - 1)) &&
      !INSIDE_A_VALUE.test(haystack.charAt(end)) &&
      (how === "encoded" || !AFTER_A_NAME.test(haystack.slice(end, end + 8)))
    ) {
      return true;
    }
  }
  return false;
}

/** Whether a disguise is in any of these texts. */
function isIn(haystacks: readonly string[], { text, how, isWholeValue }: Disguise): boolean {
  return haystacks.some((haystack) =>
    isWholeValue ? includesWholeValue(haystack, text, how) : haystack.includes(text),
  );
}

/** The values typed in a page's fields and not yet submitted. */
export class TypedMemory {
  readonly #fields = new Map<string, FieldMemory>();

  /**
   * Remember a field's current value, of a kind, in a form. Empty or short values are skipped, and
   * so are disguises that one already kept would find: "jane@example.com" covers
   * "jane@example.com.au".
   */
  remember(fieldKey: string, formKey: string, kind: DetailKind, value: string): void {
    const made = [...disguisesOf(value, kind), ...rareDisguisesOf(value, kind)];
    if (made.length === 0) {
      return;
    }
    let field = this.#fields.get(fieldKey);
    if (field === undefined || field.formKey !== formKey) {
      field = { formKey, kind, disguises: new Map() };
      this.#fields.set(fieldKey, field);
      const [oldest] = this.#fields.keys();
      if (this.#fields.size > MOST_FIELDS && oldest !== undefined) {
        this.#fields.delete(oldest);
      }
    }
    field.kind = kind;
    const { disguises } = field;
    for (const disguise of made) {
      const isCovered = [...disguises.values()].some(
        (kept) =>
          !kept.isWholeValue && kept.how === disguise.how && disguise.text.includes(kept.text),
      );
      if (!isCovered) {
        disguises.delete(disguise.text);
        disguises.set(disguise.text, disguise);
      }
    }
    for (const oldest of disguises.keys()) {
      if (disguises.size <= MOST_DISGUISES_PER_FIELD) {
        break;
      }
      disguises.delete(oldest);
    }
  }

  /** Forget the values of every field in a form: the form was submitted. */
  release(formKey: string): void {
    for (const [fieldKey, field] of this.#fields) {
      if (field.formKey === formKey) {
        this.#fields.delete(fieldKey);
      }
    }
  }

  /** Forget everything. */
  clear(): void {
    this.#fields.clear();
  }

  /** Whether any typed value waits to be submitted. */
  get isHolding(): boolean {
    return this.#fields.size > 0;
  }

  /** Whether a password waits to be submitted. */
  get isHoldingPassword(): boolean {
    return [...this.#fields.values()].some((field) => field.kind === "password");
  }

  /**
   * Find a typed value in some pieces of a request (its address, its body), each searched as sent
   * (lowercased, so Base64's `+` survives), decoded, and with Base64 unwrapped. The longest
   * match is the one reported. `kinds` limits the search, as when only passwords count for a destination.
   */
  findIn(pieces: readonly string[], kinds?: ReadonlySet<DetailKind>): FoundValue | null {
    const haystacks = [...new Set(pieces.filter((piece) => piece.length > 0).flatMap(readingsOf))];
    let best: { found: FoundValue; length: number } | null = null;
    for (const { kind, disguises } of this.#fields.values()) {
      if (kinds !== undefined && !kinds.has(kind)) {
        continue;
      }
      for (const disguise of disguises.values()) {
        const { length } = disguise.text;
        if (length > (best?.length ?? 0) && isIn(haystacks, disguise)) {
          best = { found: { kind, how: disguise.how }, length };
        }
      }
    }
    return best?.found ?? null;
  }
}
