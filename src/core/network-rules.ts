/**
 * Chrome network rules (`declarativeNetRequest` session rules) that hold typed values at the
 * network level, for one tab: one rule per form a value can take in an address, and one rule per
 * session recorder that pauses its uploads while a form has unsent typing. Built here as plain
 * objects so they are tested without Chrome; the service worker adds and removes them.
 */
import { addressFormsOf, type DetailKind, type DisguiseHow } from "./disguises.ts";
import { allTrackerDomains, sessionRecorders } from "./trackers.ts";

/** A rule, in the shape `chrome.declarativeNetRequest.updateSessionRules` takes. */
export interface NetworkRule {
  readonly id: number;
  readonly priority: number;
  readonly action: { readonly type: "block" };
  readonly condition: {
    readonly urlFilter?: string;
    readonly requestDomains?: readonly string[];
    readonly domainType?: "firstParty" | "thirdParty";
    readonly tabIds: readonly number[];
    readonly resourceTypes: readonly string[];
  };
}

/** What a rule stands for, kept beside it so the popup can name what it held. */
export interface RuleMeaning {
  readonly kind: DetailKind | "typing";
  readonly how: DisguiseHow;
  readonly company: string;
}

/** Every request type except the page itself: a typed value is never held from a navigation. */
const EVERY_SUBRESOURCE = [
  "sub_frame",
  "stylesheet",
  "script",
  "image",
  "font",
  "object",
  "xmlhttprequest",
  "ping",
  "csp_report",
  "media",
  "websocket",
  "webtransport",
  "other",
] as const;

/** The request types a session recorder uploads with; its script still loads. */
const UPLOADS = ["xmlhttprequest", "ping", "websocket", "other"] as const;

/** Every tracker domain, built once. */
const TRACKER_DOMAINS = allTrackerDomains();

/**
 * Rules that hold one typed value's address forms in a tab: from listed trackers, or from every
 * other site in stricter mode and for passwords. Ids start at `firstId`.
 */
export function valueRules(
  firstId: number,
  tabId: number,
  value: string,
  kind: DetailKind,
  isStrict: boolean,
): { rule: NetworkRule; meaning: RuleMeaning }[] {
  const everyOtherSite = isStrict || kind === "password";
  return addressFormsOf(value, kind).map((form, index) => ({
    rule: {
      id: firstId + index,
      priority: 1,
      action: { type: "block" },
      condition: {
        urlFilter: form.text,
        ...(everyOtherSite ? {} : { requestDomains: TRACKER_DOMAINS }),
        domainType: "thirdParty",
        tabIds: [tabId],
        resourceTypes: EVERY_SUBRESOURCE,
      },
    },
    meaning: { kind, how: form.how, company: everyOtherSite ? "Another site" : "A tracker" },
  }));
}

/** Rules that pause every session recorder's uploads in a tab, one per recorder company. */
export function recorderRules(
  firstId: number,
  tabId: number,
): { rule: NetworkRule; meaning: RuleMeaning }[] {
  return sessionRecorders().map((recorder, index) => ({
    rule: {
      id: firstId + index,
      priority: 1,
      action: { type: "block" },
      condition: {
        requestDomains: recorder.domains,
        domainType: "thirdParty",
        tabIds: [tabId],
        resourceTypes: UPLOADS,
      },
    },
    meaning: { kind: "typing", how: "as typed", company: recorder.company },
  }));
}
