/**
 * The rules for fields that Chrome's autofill filled and the person can't see: which are worth
 * emptying, and the words for what was in them. Sign-in is left alone: a password only ever goes to
 * the site it belongs to, and two-step sign-in forms hide one field while you fill in the other.
 */
import type { FieldDescription } from "./form-rules.ts";

/** What a hidden field held, in words, in the order they are listed. */
export const HIDDEN_DETAILS = [
  "card details",
  "address",
  "phone number",
  "email address",
  "name",
  "birthday",
  "company",
  "other details",
] as const;

/** One of those words. */
export type HiddenDetail = (typeof HIDDEN_DETAILS)[number];

/** Marks of a field that signs you in, by its `autocomplete`. */
const SIGN_IN_AUTOCOMPLETE = /password|username|one-time-code|webauthn/;

/** Marks of a password field, by its words. */
const PASSWORD_WORDS = /passw(or)?d|passcode|passphrase|\bpwd\b/i;

/** How each detail is told: by a field's `autocomplete` first, then by its words. */
const DETAIL_MARKS: readonly {
  readonly detail: HiddenDetail;
  readonly autocomplete: RegExp;
  readonly words: RegExp;
}[] = [
  {
    detail: "card details",
    autocomplete: /\bcc-/,
    words: /\bcard|card.?(number|no|holder|exp)|\bcv[cv]\b|expir/i,
  },
  { detail: "email address", autocomplete: /\bemail/, words: /e-?mail/i },
  { detail: "phone number", autocomplete: /\btel/, words: /phone|mobile|\btel\b/i },
  {
    detail: "address",
    autocomplete: /address|postal-code|country/,
    words: /address|street|city|town|zip|post.?(al|code)|state|province|county|country/i,
  },
  { detail: "company", autocomplete: /organization/, words: /company|organi[sz]ation/i },
  { detail: "birthday", autocomplete: /\bbday/, words: /birth|\bdob\b/i },
  { detail: "name", autocomplete: /name/, words: /name/i },
];

/**
 * What a filled field the person can't see holds, or null when it is part of signing in and is left
 * as it is. An email address or an unnamed field beside a password counts as the user name.
 */
export function hiddenDetailOf(
  field: FieldDescription,
  isBesidePassword: boolean,
): HiddenDetail | null {
  const autocomplete = field.autocomplete.toLowerCase();
  if (
    field.type.toLowerCase() === "password" ||
    SIGN_IN_AUTOCOMPLETE.test(autocomplete) ||
    PASSWORD_WORDS.test(field.words)
  ) {
    return null;
  }
  const mark =
    DETAIL_MARKS.find((candidate) => candidate.autocomplete.test(autocomplete)) ??
    DETAIL_MARKS.find((candidate) => candidate.words.test(field.words));
  const isMaybeUserName =
    mark === undefined || mark.detail === "email address" || /user|login/i.test(field.words);
  return isBesidePassword && isMaybeUserName ? null : (mark?.detail ?? "other details");
}
