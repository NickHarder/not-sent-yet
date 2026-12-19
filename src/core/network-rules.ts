/**
 * Chrome network rules (`declarativeNetRequest` session rules) that hold typed values at the
 * network level, for one tab: one rule per form a value can take in an address, and one rule per
 * session recorder that pauses its uploads while a form has unsent typing. Built here as plain
 * objects so they are tested without Chrome; the service worker adds and removes them.
 */
import { addressFormsOf, type DetailKind, type DisguiseHow } from "./disguises.ts";
import { type SavedDetails, savedAddressForms } from "./saved-details.ts";
import type { Settings } from "./settings.ts";
import { allTrackerDomains, SIGN_IN_AND_PAYMENT_DOMAINS, sessionRecorders } from "./trackers.ts";

/** A rule, in the shape `chrome.declarativeNetRequest.updateSessionRules` takes. */
export interface NetworkRule {
  readonly id: number;
  readonly priority: number;
  readonly action: { readonly type: "block" | "allow" };
  readonly condition: {
    readonly urlFilter?: string;
    readonly requestDomains?: readonly string[];
    readonly excludedRequestDomains?: readonly string[];
    readonly excludedInitiatorDomains?: readonly string[];
    readonly domainType?: "firstParty" | "thirdParty";
    readonly tabIds?: readonly number[];
    readonly resourceTypes: readonly string[];
  };
}

/**
 * Every rule that holds a send has this priority. A rule that only notes a send has a lower one,
 * so it never stands in the way of a hold.
 */
export const HOLD_PRIORITY = 2;

/** The priority of a rule that lets a send through and only notes it for the popup. */
export const NOTE_PRIORITY = 1;

/** What a rule stands for, kept beside it so the popup can name what it held. */
export interface RuleMeaning {
  readonly kind: DetailKind | "typing";
  readonly how: DisguiseHow;
  readonly company: string;
  /** True for a rule that let a saved detail through to a site that isn't a known tracker. */
  readonly isNoted?: boolean;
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
      priority: HOLD_PRIORITY,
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
      priority: HOLD_PRIORITY,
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

/**
 * Rules for every tab that hold saved details: each address form of each detail is held from
 * listed trackers (from every other site in stricter mode) and, outside stricter mode, noted when
 * it goes to any other site. Sign-in and payment services are left out of both, and so are pages
 * from paused sites. None when switched off. Ids start at `firstId`.
 */
export function savedDetailRules(
  firstId: number,
  details: SavedDetails,
  settings: Settings,
): { rule: NetworkRule; meaning: RuleMeaning }[] {
  if (!settings.isOn) {
    return [];
  }
  const pausedSites =
    settings.pausedSites.length > 0 ? { excludedInitiatorDomains: settings.pausedSites } : {};
  const forms = [
    ...details.emails.flatMap((email) =>
      savedAddressForms(email, "email").map((form) => ({ form, kind: "email" as const })),
    ),
    ...details.phones.flatMap((phone) =>
      savedAddressForms(phone, "phone").map((form) => ({ form, kind: "phone" as const })),
    ),
  ];
  const made: { rule: NetworkRule; meaning: RuleMeaning }[] = [];
  let id = firstId;
  for (const { form, kind } of forms) {
    made.push({
      rule: {
        id: id++,
        priority: HOLD_PRIORITY,
        action: { type: "block" },
        condition: {
          urlFilter: form.text,
          ...(settings.isStrict ? {} : { requestDomains: TRACKER_DOMAINS }),
          excludedRequestDomains: SIGN_IN_AND_PAYMENT_DOMAINS,
          ...pausedSites,
          domainType: "thirdParty",
          resourceTypes: EVERY_SUBRESOURCE,
        },
      },
      meaning: { kind, how: form.how, company: settings.isStrict ? "Another site" : "A tracker" },
    });
    if (!settings.isStrict) {
      made.push({
        rule: {
          id: id++,
          priority: NOTE_PRIORITY,
          action: { type: "allow" },
          condition: {
            urlFilter: form.text,
            excludedRequestDomains: [...SIGN_IN_AND_PAYMENT_DOMAINS, ...TRACKER_DOMAINS],
            ...pausedSites,
            domainType: "thirdParty",
            resourceTypes: EVERY_SUBRESOURCE,
          },
        },
        meaning: { kind, how: form.how, company: "Another site", isNoted: true },
      });
    }
  }
  return made;
}
