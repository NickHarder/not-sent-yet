/**
 * Every sentence Not Sent Yet shows about what it held: the page note, the popup's list and
 * counts. Words follow the family's voice: plain, short, "your browser", no exclamation marks.
 */
import type { DetailKind, DisguiseHow } from "./disguises.ts";
import type { HiddenDetail } from "./hidden-fields.ts";

/** What the popup lists for one held send. */
export interface HeldEntry {
  /** What was held; "typing" stands for a session recorder's paused upload. */
  readonly kind: DetailKind | "typing";
  readonly how: DisguiseHow;
  readonly company: string;
  readonly site: string;
  /** When the newest was, in milliseconds since 1970. */
  readonly at: number;
  /** How many sends. */
  readonly count: number;
}

/** Whom sends from a page's workers are paused from, when typing was passed to one. */
export const BACKGROUND_SENDS = "Trackers";

/** Each kind of detail, named as a person would. */
const DETAIL_NAMES: Record<DetailKind | "typing", string> = {
  email: "email address",
  phone: "phone number",
  password: "password",
  name: "name",
  text: "typing",
  typing: "typing",
};

/** A kind of detail named in a sentence: "email address". */
export function detailName(kind: DetailKind | "typing"): string {
  return DETAIL_NAMES[kind];
}

/** Capitalise a sentence's first letter. */
function capitalised(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A held send's first column in the popup: "Email address, hashed". */
export function entryDetailWords(entry: Pick<HeldEntry, "kind" | "how" | "company">): string {
  if (entry.kind === "typing") {
    return entry.company === BACKGROUND_SENDS
      ? "Background sends, paused"
      : "Typing, recorder paused";
  }
  const name = capitalised(detailName(entry.kind));
  return entry.how === "as typed" ? name : `${name}, ${entry.how}`;
}

/** A held send's second column: "LiveRamp, 2:14 PM". */
export function entryWhoWords(entry: Pick<HeldEntry, "company" | "at">, locale?: string): string {
  const time = new Date(entry.at).toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
  return `${entry.company}, ${time}`;
}

/** The note shown on the page the first time something is held there. */
export function pageNoteWords(kind: DetailKind | "typing", company: string): string {
  if (kind === "typing") {
    return `Not sent yet: ${company} won't get your typing until you submit.`;
  }
  return `Not sent yet: your ${detailName(kind)} was kept from ${company}.`;
}

/** Join words into a list: "name, address and phone number". */
function listed(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** The note on the page when fields the person can't see were emptied, or when one is needed. */
export function hiddenNoteWords(details: readonly HiddenDetail[], isNeeded: boolean): string {
  return isNeeded
    ? `Not sent yet: this form needs a hidden field, your ${listed(details)}.`
    : `Not sent yet: autofill put your ${listed(details)} in hidden fields. They were emptied.`;
}

/** The popup's line about them; empty when there are none. */
export function hiddenLineWords(details: readonly HiddenDetail[]): string {
  return details.length === 0 ? "" : `Hidden fields emptied: ${listed(details)}.`;
}

/** The button that fills them in again. */
export const PUT_BACK_WORDS = "Put back";

/** "1 send" or "3 sends". */
function sends(count: number): string {
  return count === 1 ? "1 send" : `${count.toLocaleString("en-US")} sends`;
}

/** How the current tab stands, for the popup. */
export type TabStanding =
  | "not a web page"
  | "closed to extensions"
  | "off"
  | "paused"
  | "needs reload"
  | "holding";

/** The popup's headline and the line under it. */
export function tabWords(
  standing: TabStanding,
  site: string,
  count: number,
): { readonly headline: string; readonly subline: string } {
  switch (standing) {
    case "not a web page":
      return { headline: "Not Sent Yet works on web pages.", subline: "" };
    case "closed to extensions":
      return { headline: "Chrome keeps extensions off this page.", subline: "" };
    case "off":
      return { headline: "Not Sent Yet is off.", subline: "Nothing is held on any site." };
    case "paused":
      return { headline: `Paused on ${site}`, subline: "Nothing is held here." };
    case "needs reload":
      return {
        headline: "Not holding on this page yet",
        subline: "Reload it to start. Save your typing first.",
      };
    case "holding":
      return count === 0
        ? {
            headline: `Nothing held on ${site} yet`,
            subline: "Trackers wait until you press Submit.",
          }
        : { headline: `Held on ${site}: ${sends(count)}`, subline: "Kept until you press Submit." };
  }
}

/** The popup's lifetime line. */
export function totalWords(total: number): string {
  return total === 0 ? "Nothing held yet." : `${sends(total)} held since you added it.`;
}

/**
 * The popup's line when saved details went to a site that isn't a known tracker and were let
 * through: "Not held: your saved email address went to a site that isn't a known tracker, 3 times."
 */
export function notedWords(kinds: readonly (DetailKind | "typing")[], count: number): string {
  if (count === 0 || kinds.length === 0) {
    return "";
  }
  const what = listed([...new Set(kinds)].map(detailName));
  const times = count === 1 ? "" : `, ${count.toLocaleString("en-US")} times`;
  return `Not held: your saved ${what} went to a site that isn’t a known tracker${times}. To hold it there too, turn on Hold from more than trackers.`;
}
