/**
 * The email addresses and phone numbers a person saves in Settings, so they are held from
 * trackers on every page even when not typed there: how they are kept in `chrome.storage.local`,
 * checked when added, shown masked, and turned into every form a tracker might receive.
 */
import { addressFormsOf, type Disguise } from "./disguises.ts";
import { looksLikeEmail } from "./form-rules.ts";
import { md5Hex, sha1Hex, sha256Hex } from "./hashes.ts";

/** Where the saved details are kept. */
export const SAVED_DETAILS_KEY = "savedDetails";

/** Most email addresses saved. */
export const MOST_EMAILS = 5;

/** Most phone numbers saved. */
export const MOST_PHONES = 3;

/** Fewest and most digits in a phone number (E.164 allows up to 15). */
const FEWEST_PHONE_DIGITS = 7;
const MOST_PHONE_DIGITS = 15;

/** The saved details. */
export interface SavedDetails {
  readonly emails: readonly string[];
  readonly phones: readonly string[];
}

/** Nothing saved. */
export const NO_SAVED_DETAILS: SavedDetails = { emails: [], phones: [] };

/** The two kinds of detail that can be saved. */
export type SavedKind = "email" | "phone";

/** An email address as kept: trimmed and lowercased, or null when it isn't one. */
export function normalisedEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return looksLikeEmail(email) ? email : null;
}

/**
 * A phone number as kept: its digits, with a leading `+` when it was typed with one, or null when
 * it has too few or too many digits or holds letters.
 */
export function normalisedPhone(value: string): string | null {
  const typed = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(typed)) {
    return null;
  }
  const digits = typed.replace(/\D/g, "");
  if (digits.length < FEWEST_PHONE_DIGITS || digits.length > MOST_PHONE_DIGITS) {
    return null;
  }
  return typed.startsWith("+") ? `+${digits}` : digits;
}

/** Read stored details, dropping anything malformed and keeping within the limits. */
export function savedDetailsFrom(stored: unknown): SavedDetails {
  if (typeof stored !== "object" || stored === null) {
    return NO_SAVED_DETAILS;
  }
  const record = stored as Record<string, unknown>;
  const listOf = (raw: unknown, normalise: (value: string) => string | null, most: number) =>
    Array.isArray(raw)
      ? [
          ...new Set(
            raw.flatMap((item) => {
              const normal = typeof item === "string" ? normalise(item) : null;
              return normal === null ? [] : [normal];
            }),
          ),
        ].slice(0, most)
      : [];
  return {
    emails: listOf(record.emails, normalisedEmail, MOST_EMAILS),
    phones: listOf(record.phones, normalisedPhone, MOST_PHONES),
  };
}

/** The details with one added, or the reason it wasn't, in words for the settings page. */
export function withDetailAdded(
  details: SavedDetails,
  kind: SavedKind,
  value: string,
): { readonly details: SavedDetails; readonly problem: string | null } {
  const isEmail = kind === "email";
  const normal = isEmail ? normalisedEmail(value) : normalisedPhone(value);
  if (normal === null) {
    return {
      details,
      problem: isEmail
        ? "That doesn’t look like an email address."
        : "That doesn’t look like a phone number.",
    };
  }
  const list = isEmail ? details.emails : details.phones;
  if (list.includes(normal)) {
    return { details, problem: "That one is already saved." };
  }
  const most = isEmail ? MOST_EMAILS : MOST_PHONES;
  if (list.length >= most) {
    return {
      details,
      problem: isEmail
        ? `You can save up to ${most} email addresses.`
        : `You can save up to ${most} phone numbers.`,
    };
  }
  return {
    details: isEmail
      ? { ...details, emails: [...list, normal] }
      : { ...details, phones: [...list, normal] },
    problem: null,
  };
}

/** The details without one. */
export function withDetailRemoved(
  details: SavedDetails,
  kind: SavedKind,
  value: string,
): SavedDetails {
  return kind === "email"
    ? { ...details, emails: details.emails.filter((email) => email !== value) }
    : { ...details, phones: details.phones.filter((phone) => phone !== value) };
}

/** An email address shown masked: "j•••@example.com". */
export function maskedEmail(email: string): string {
  const at = email.indexOf("@");
  return at <= 0 ? "•••" : `${email.charAt(0)}•••${email.slice(at)}`;
}

/** A phone number shown masked, with its last four digits: "•••4567". */
export function maskedPhone(phone: string): string {
  return `•••${phone.replace(/\D/g, "").slice(-4)}`;
}

/** Google's normalising of a Gmail address: dots dropped from the part before the @. */
function gmailWithoutDots(email: string): string | null {
  const match = /^([^@]+)@(gmail\.com|googlemail\.com)$/.exec(email);
  if (match === null) {
    return null;
  }
  const [, local = "", domain = ""] = match;
  return local.includes(".") ? `${local.replace(/\./g, "")}@${domain}` : null;
}

/**
 * Every form a saved detail can take in a request's address: as for typed details, plus, for a
 * Gmail address, the hashes of it without dots, which is how Google asks sites to hash it.
 */
export function savedAddressForms(value: string, kind: SavedKind): Disguise[] {
  const forms = addressFormsOf(value, kind);
  if (kind === "email") {
    const dotless = gmailWithoutDots(value);
    if (dotless !== null) {
      forms.push(
        { text: md5Hex(dotless), how: "hashed" },
        { text: sha1Hex(dotless), how: "hashed" },
        { text: sha256Hex(dotless), how: "hashed" },
      );
    }
  }
  return forms;
}
