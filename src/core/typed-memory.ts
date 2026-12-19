/**
 * What you have typed on this page and not yet submitted: every version of every field's value,
 * with its disguises, grouped by form so pressing Submit releases one form and not the others.
 * It lives only in the page's memory and is gone when the page is.
 */
import { type DetailKind, type Disguise, type DisguiseHow, disguisesOf } from "./disguises.ts";

/** Most versions of one field's value that are kept; older ones go first. */
export const MOST_VERSIONS_PER_FIELD = 200;

/** Most characters of a request that are searched; the rest is ignored. */
export const MOST_CHARACTERS_SEARCHED = 256 * 1024;

/** A typed value found inside a request. */
export interface FoundValue {
  readonly kind: DetailKind;
  readonly how: DisguiseHow;
}

/** One field's unsent versions. */
interface FieldMemory {
  readonly formKey: string;
  kind: DetailKind;
  /** Each version's disguises, keyed by the version as typed. */
  readonly versions: Map<string, readonly Disguise[]>;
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

/** The values typed in a page's fields and not yet submitted. */
export class TypedMemory {
  readonly #fields = new Map<string, FieldMemory>();

  /** Remember a field's current value, of a kind, in a form. Empty or short values are skipped. */
  remember(fieldKey: string, formKey: string, kind: DetailKind, value: string): void {
    const disguises = disguisesOf(value, kind);
    if (disguises.length === 0) {
      return;
    }
    let field = this.#fields.get(fieldKey);
    if (field === undefined || field.formKey !== formKey) {
      field = { formKey, kind, versions: new Map() };
      this.#fields.set(fieldKey, field);
    }
    field.kind = kind;
    const typed = value.trim();
    field.versions.delete(typed);
    field.versions.set(typed, disguises);
    while (field.versions.size > MOST_VERSIONS_PER_FIELD) {
      const oldest = field.versions.keys().next();
      if (oldest.done === true) {
        break;
      }
      field.versions.delete(oldest.value);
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
    for (const field of this.#fields.values()) {
      if (field.kind === "password") {
        return true;
      }
    }
    return false;
  }

  /**
   * Find a typed value in some pieces of a request (its address, its body), each searched as sent
   * (lowercased, so Base64's `+` survives) and decoded for matching. Longer versions are tried first, so the fullest match is the one reported; `kinds`
   * limits the search, as when only passwords count for a destination.
   */
  findIn(pieces: readonly string[], kinds?: ReadonlySet<DetailKind>): FoundValue | null {
    const haystacks = pieces
      .filter((piece) => piece.length > 0)
      .flatMap((piece) => [
        piece.slice(0, MOST_CHARACTERS_SEARCHED).toLowerCase(),
        decodedForMatching(piece),
      ]);
    if (haystacks.length === 0) {
      return null;
    }
    let best: { found: FoundValue; length: number } | null = null;
    for (const field of this.#fields.values()) {
      if (kinds !== undefined && !kinds.has(field.kind)) {
        continue;
      }
      for (const disguises of field.versions.values()) {
        for (const disguise of disguises) {
          if (best !== null && disguise.text.length <= best.length) {
            continue;
          }
          if (haystacks.some((haystack) => haystack.includes(disguise.text))) {
            best = { found: { kind: field.kind, how: disguise.how }, length: disguise.text.length };
          }
        }
      }
    }
    return best?.found ?? null;
  }
}
