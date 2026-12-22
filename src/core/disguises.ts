/**
 * What a typed value can look like by the time a tracker sends it: as typed, encoded for an
 * address, Base64, or hashed the way ad platforms ask sites to hash email addresses and phone
 * numbers. Each disguise keeps how it was made, so the popup can say "Email address, hashed".
 */
import {
  base64Forms,
  base64Unpadded,
  hexToBase64,
  md5Hex,
  sha1Hex,
  sha256Hex,
  utf8Bytes,
} from "./hashes.ts";

/** The kinds of detail Not Sent Yet tells apart; the popup names each in words. */
export type DetailKind = "email" | "phone" | "password" | "name" | "text";

/** How a value was changed before it was sent. */
export type DisguiseHow = "as typed" | "encoded" | "hashed";

/** One form a typed value can take inside a request, lowercased for matching. */
export interface Disguise {
  readonly text: string;
  readonly how: DisguiseHow;
  /**
   * True for a form so short or common that finding it inside a longer word proves nothing: "pass"
   * is in "passenger". It counts only as a whole value, such as `p=pass&` or `"pass"`.
   */
  readonly isWholeValue: boolean;
}

/** Shortest plain text, in characters, that counts as typed text worth holding. */
const SHORTEST_TEXT = 5;

/** Shortest password: a four-digit PIN. */
const SHORTEST_PASSWORD = 4;

/** Shortest value of any other kind, in characters. */
const SHORTEST_DETAIL = 3;

/** Longest start of a value that is looked for; the rest adds nothing to recognising it. */
export const LONGEST_SEARCHED = 40;

/** Shortest value of any kind that is telling wherever it appears, inside other text too. */
const SHORTEST_TELLING_TEXT = 24;

/** Shortest password that is telling anywhere, when it is more than one plain word. */
const SHORTEST_TELLING_PASSWORD = 8;

/** Fewest digits of a phone or card number that are telling anywhere. */
const FEWEST_TELLING_DIGITS = 9;

/** A complete-looking email address: something@domain.tld. */
const COMPLETE_EMAIL = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

/** Fewest digits in a phone number worth hashing. */
const FEWEST_PHONE_DIGITS = 7;

/** The shortest value of a kind that is remembered at all. */
function shortestFor(kind: DetailKind): number {
  if (kind === "text") {
    return SHORTEST_TEXT;
  }
  return kind === "password" ? SHORTEST_PASSWORD : SHORTEST_DETAIL;
}

/** Whether a value looks like a whole email address. */
export function looksLikeEmail(value: string): boolean {
  return COMPLETE_EMAIL.test(value.trim());
}

/** Whether finding this lowercased value anywhere in a request means the request carries it. */
function isTelling(lowered: string, kind: DetailKind): boolean {
  if (lowered.length >= SHORTEST_TELLING_TEXT) {
    return true;
  }
  switch (kind) {
    case "email":
      return COMPLETE_EMAIL.test(lowered);
    case "password":
      return lowered.length >= SHORTEST_TELLING_PASSWORD && /[^a-z]/.test(lowered);
    default:
      return false;
  }
}

/** Hashes of one normalised value, lowercase: hex, and SHA-256 in Base64 as Google's tag sends it. */
function hashesOf(normalised: string): Disguise[] {
  const sha256 = sha256Hex(normalised);
  const texts = [md5Hex(normalised), sha1Hex(normalised), sha256, ...hexToBase64(sha256)];
  return texts.map((text) => ({ text: text.toLowerCase(), how: "hashed", isWholeValue: false }));
}

/** The normalised forms of a phone number ad platforms hash: digits, and with a US country code. */
function phoneForms(digits: string): string[] {
  const forms = [digits, `+${digits}`];
  if (digits.length === 10) {
    forms.push(`1${digits}`, `+1${digits}`);
  }
  return forms;
}

/** Google's normalising of a Gmail address, when it differs: no dots before the @. */
function gmailWithoutDots(email: string): string | null {
  const match = /^([^@]+)@(gmail\.com|googlemail\.com)$/.exec(email);
  const [, local = "", domain = ""] = match ?? [];
  return local.includes(".") ? `${local.replace(/\./g, "")}@${domain}` : null;
}

/** Forms with each text kept once. */
function withoutRepeats(forms: readonly Disguise[]): Disguise[] {
  return [...new Map(forms.toReversed().map((form) => [form.text, form])).values()].toReversed();
}

/**
 * Every disguise of a value of a kind: as typed and lowercased, in Base64 (alone or inside a longer
 * Base64 body), and, for an email address, phone number or name that looks complete, hashed.
 * Matching is done on lowercased, decoded requests, so URL-encoding needs no entry here.
 */
export function disguisesOf(value: string, kind: DetailKind): Disguise[] {
  const typed = value.trim().slice(0, LONGEST_SEARCHED).trim();
  if (typed.length < shortestFor(kind)) {
    return [];
  }
  const lowered = typed.toLowerCase();
  const telling = isTelling(lowered, kind);
  const disguises: Disguise[] = [{ text: lowered, how: "as typed", isWholeValue: !telling }];
  for (const source of new Set([typed, lowered])) {
    const texts = telling ? base64Forms(source) : [base64Unpadded(source)];
    for (const text of texts) {
      disguises.push({ text: text.toLowerCase(), how: "encoded", isWholeValue: !telling });
    }
  }
  const digits = typed.replace(/\D/g, "");
  if (digits.length >= FEWEST_PHONE_DIGITS && /^[\d\s().+-]+$/.test(typed)) {
    const isWholeValue = digits.length < FEWEST_TELLING_DIGITS;
    disguises.push({ text: digits, how: "as typed", isWholeValue });
    if (kind === "phone") {
      disguises.push(...phoneForms(digits).flatMap(hashesOf));
    }
  }
  // A cut value would hash to something no tracker sends.
  const whole = value.trim().toLowerCase();
  if (kind === "email" && COMPLETE_EMAIL.test(whole)) {
    const dotless = gmailWithoutDots(whole);
    disguises.push(...hashesOf(whole), ...(dotless === null ? [] : hashesOf(dotless)));
  } else if (kind === "name") {
    disguises.push(...hashesOf(whole));
  }
  return withoutRepeats(disguises);
}

/** Fewest characters for the rarer disguises: fewer could turn up in a request by chance. */
const SHORTEST_RARELY_DISGUISED = 8;

/**
 * Rarer disguises, looked for in what the page guard reads and not in network rules, to keep those
 * few: written backwards, as hex, and as a list of character codes.
 */
export function rareDisguisesOf(value: string, kind: DetailKind): Disguise[] {
  const typed = value.trim().slice(0, LONGEST_SEARCHED).trim();
  const lowered = typed.toLowerCase();
  if (typed.length < SHORTEST_RARELY_DISGUISED || !isTelling(lowered, kind)) {
    return [];
  }
  const texts = [typed, lowered].flatMap((source) => {
    const bytes = [...utf8Bytes(source)];
    return [
      [...lowered].reverse().join(""),
      bytes.map((byte) => byte.toString(16).padStart(2, "0")).join(""),
      bytes.join(","),
    ];
  });
  return [...new Set(texts)].map((text) => ({ text, how: "encoded", isWholeValue: false }));
}

/** Characters a Chrome network rule's address pattern treats as wildcards or anchors. */
const RULE_PATTERN_SPECIAL = /[*^|]/;

/**
 * The patterns Chrome's network rules look for in a request's address: each disguise, plus the
 * URL-encoded form of the value with `%20` and `+` for spaces. A form that counts only as a whole
 * value is written `=form^`, a whole parameter. Forms the rule syntax can't hold are left to the
 * page guard, as are ones that another pattern already covers.
 */
export function addressPatternsOf(
  value: string,
  kind: DetailKind,
): { readonly pattern: string; readonly how: DisguiseHow }[] {
  const [plain, ...others] = disguisesOf(value, kind);
  if (plain === undefined) {
    return [];
  }
  const encoded = encodeURIComponent(value.trim().slice(0, LONGEST_SEARCHED).trim()).toLowerCase();
  const forms = withoutRepeats([
    plain,
    { ...plain, text: encoded },
    { ...plain, text: encoded.replace(/%20/g, "+") },
    ...others,
  ]).filter((form) => !RULE_PATTERN_SPECIAL.test(form.text) && /^[\x21-\x7e]+$/.test(form.text));
  return forms
    .filter(
      (form) =>
        !forms.some(
          (other) => other !== form && !other.isWholeValue && form.text.includes(other.text),
        ),
    )
    .map((form) => ({ pattern: form.isWholeValue ? `=${form.text}^` : form.text, how: form.how }));
}
