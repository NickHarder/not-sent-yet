/**
 * What a typed value can look like by the time a tracker sends it: as typed, encoded for an
 * address, Base64, or hashed the way ad platforms ask sites to hash email addresses and phone
 * numbers. Each disguise keeps how it was made, so the popup can say "Email address, hashed".
 */
import { base64Unpadded, md5Hex, sha1Hex, sha256Hex } from "./hashes.ts";

/** The kinds of detail Not Sent Yet tells apart; the popup names each in words. */
export type DetailKind = "email" | "phone" | "password" | "name" | "text";

/** How a value was changed before it was sent. */
export type DisguiseHow = "as typed" | "encoded" | "hashed";

/** One form a typed value can take inside a request, lowercased for matching. */
export interface Disguise {
  readonly text: string;
  readonly how: DisguiseHow;
}

/** Shortest plain text, in characters, that counts as typed text worth holding. */
export const SHORTEST_TEXT = 5;

/** Shortest value of any other kind, in characters. */
export const SHORTEST_DETAIL = 3;

/** Shortest value whose Base64 form is worth looking for: shorter ones match by chance. */
const SHORTEST_FOR_BASE64 = 6;

/** A complete-looking email address: something@domain.tld. */
const COMPLETE_EMAIL = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

/** Fewest digits in a phone number worth hashing. */
const FEWEST_PHONE_DIGITS = 7;

/** The shortest value of a kind that is remembered at all. */
export function shortestFor(kind: DetailKind): number {
  return kind === "text" ? SHORTEST_TEXT : SHORTEST_DETAIL;
}

/** Hashes of one normalised value, each lowercase hex. */
function hashesOf(normalised: string): Disguise[] {
  return [
    { text: md5Hex(normalised), how: "hashed" },
    { text: sha1Hex(normalised), how: "hashed" },
    { text: sha256Hex(normalised), how: "hashed" },
  ];
}

/** The normalised forms of a phone number ad platforms hash: digits, and with a US country code. */
function phoneForms(value: string): string[] {
  const digits = value.replace(/\D/g, "");
  if (digits.length < FEWEST_PHONE_DIGITS) {
    return [];
  }
  const forms = [digits, `+${digits}`];
  if (digits.length === 10) {
    forms.push(`1${digits}`, `+1${digits}`);
  }
  return forms;
}

/**
 * Every disguise of a value of a kind: as typed and lowercased, Base64 of both, and, for an email
 * address, phone number or name that looks complete, its MD5, SHA-1 and SHA-256. Duplicates are
 * dropped. Matching is done on lowercased, decoded requests, so URL-encoding needs no entry here.
 */
export function disguisesOf(value: string, kind: DetailKind): Disguise[] {
  const typed = value.trim();
  if (typed.length < shortestFor(kind)) {
    return [];
  }
  const lowered = typed.toLowerCase();
  const disguises: Disguise[] = [{ text: lowered, how: "as typed" }];
  if (typed.length >= SHORTEST_FOR_BASE64) {
    for (const source of new Set([typed, lowered])) {
      const base64 = base64Unpadded(source);
      disguises.push({ text: base64.toLowerCase(), how: "encoded" });
      disguises.push({
        text: base64.replace(/\+/g, "-").replace(/\//g, "_").toLowerCase(),
        how: "encoded",
      });
    }
  }
  if (kind === "email" && COMPLETE_EMAIL.test(lowered)) {
    disguises.push(...hashesOf(lowered));
  } else if (kind === "phone") {
    const digits = value.replace(/\D/g, "");
    if (digits.length >= FEWEST_PHONE_DIGITS) {
      disguises.push({ text: digits, how: "as typed" });
    }
    for (const form of phoneForms(value)) {
      disguises.push(...hashesOf(form));
    }
  } else if (kind === "name") {
    disguises.push({ text: sha256Hex(lowered), how: "hashed" });
  }
  const seen = new Set<string>();
  return disguises.filter((disguise) => {
    if (seen.has(disguise.text)) {
      return false;
    }
    seen.add(disguise.text);
    return true;
  });
}

/** Characters a Chrome network rule's address pattern treats as wildcards or anchors. */
const RULE_PATTERN_SPECIAL = /[*^|]/;

/**
 * The forms of a value as they appear in a request's address, for Chrome's network rules: each
 * disguise, plus the URL-encoded form of the value with `%20` and `+` for spaces. Forms with a
 * character the rule syntax can't hold, or outside ASCII, are left to the page guard.
 */
export function addressFormsOf(value: string, kind: DetailKind): Disguise[] {
  const disguises = disguisesOf(value, kind);
  if (disguises.length === 0) {
    return [];
  }
  const typed = value.trim();
  const encoded = encodeURIComponent(typed).toLowerCase();
  const forms: Disguise[] = [...disguises];
  forms.push(
    { text: encoded, how: "encoded" },
    { text: encoded.replace(/%20/g, "+"), how: "encoded" },
  );
  const seen = new Set<string>();
  return forms.filter((form) => {
    const usable =
      form.text.length >= shortestFor(kind) &&
      !RULE_PATTERN_SPECIAL.test(form.text) &&
      /^[\x21-\x7e]+$/.test(form.text) &&
      !seen.has(form.text);
    seen.add(form.text);
    return usable;
  });
}
