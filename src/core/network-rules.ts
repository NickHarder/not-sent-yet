/**
 * Chrome network rules (`declarativeNetRequest` session rules) that hold typed values at the
 * network level, for one tab: one rule per form a value can take in an address, and one rule per
 * session recorder that pauses its uploads while a form has unsent typing. Built here as plain
 * objects so they are tested without Chrome; the service worker adds and removes them.
 *
 * What a rule stands for is written in its id, so nothing has to be kept beside the rules for the
 * popup to name what Chrome says they matched, even after they are removed.
 */
import { addressPatternsOf, type DetailKind, type DisguiseHow } from "./disguises.ts";
import type { SavedDetails } from "./saved-details.ts";
import type { Settings } from "./settings.ts";
import {
  allTrackerDomains,
  GOOGLE_AD_PATHS,
  SIGN_IN_AND_PAYMENT_DOMAINS,
  sessionRecorders,
} from "./trackers.ts";
import { BACKGROUND_SENDS } from "./wording.ts";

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
    readonly initiatorDomains?: readonly string[];
    readonly requestMethods?: readonly string[];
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

/** What a rule stands for, so the popup can name what it held. */
export interface RuleMeaning {
  readonly kind: DetailKind | "typing";
  readonly how: DisguiseHow;
  readonly company: string;
  /** True for a rule that let a saved detail through to a site that isn't a known tracker. */
  readonly isNoted?: boolean;
}

/** The kinds and disguises, in the order rule ids count them. Only ever add to the end. */
const KINDS: readonly DetailKind[] = ["email", "phone", "password", "name", "text"];
const HOWS: readonly DisguiseHow[] = ["as typed", "encoded", "hashed"];

/** Whom a value's rule holds from, in the order rule ids count them. */
const REACHES = [
  { company: "A tracker" },
  { company: "Another site" },
  { company: "Another site", isNoted: true },
] as const;
const [FROM_TRACKERS, FROM_EVERY_SITE, NOTED] = [0, 1, 2] as const;

/** Every meaning a rule can have: a value's, then each session recorder's. */
const MEANINGS: readonly RuleMeaning[] = [
  ...KINDS.flatMap((kind) =>
    HOWS.flatMap((how) => REACHES.map((reach) => ({ kind, how, ...reach }))),
  ),
  ...sessionRecorders().map(({ company }) => ({
    kind: "typing" as const,
    how: "as typed" as const,
    company,
  })),
  { kind: "typing", how: "as typed", company: BACKGROUND_SENDS },
];

/** Where the recorders' meanings start. */
const FIRST_RECORDER_MEANING = KINDS.length * HOWS.length * REACHES.length;

/** Rule serials wrap here, well within Chrome's 31-bit rule ids. */
const MOST_SERIALS = 2 ** 23;

/** The id of the rule with a serial number that means this. */
function ruleIdOf(serial: number, meaningIndex: number): number {
  return ((serial % MOST_SERIALS) + 1) * MEANINGS.length + meaningIndex;
}

/** What the rule with an id stands for. */
export function meaningOfRule(ruleId: number): RuleMeaning | undefined {
  return MEANINGS[ruleId % MEANINGS.length];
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
 * The rules' common part for a value: one for each of its address patterns and, when only trackers
 * are held from, one more for each of Google's ad paths on google.com.
 */
function holdRules(
  firstSerial: number,
  value: string,
  kind: DetailKind,
  isEverySite: boolean,
  condition: Partial<NetworkRule["condition"]>,
): NetworkRule[] {
  const reach = isEverySite ? FROM_EVERY_SITE : FROM_TRACKERS;
  let serial = firstSerial;
  return addressPatternsOf(value, kind).flatMap(({ pattern, how }) => {
    const places = isEverySite
      ? [{ urlFilter: pattern }]
      : [
          { urlFilter: pattern, requestDomains: TRACKER_DOMAINS },
          ...GOOGLE_AD_PATHS.map((path) => ({ urlFilter: `.google.*${path}*${pattern}` })),
        ];
    return places.map((place) => ({
      id: ruleIdOf(serial++, meaningIndexOf(kind, how, reach)),
      priority: HOLD_PRIORITY,
      action: { type: "block" as const },
      condition: {
        ...condition,
        ...place,
        domainType: "thirdParty" as const,
        resourceTypes: EVERY_SUBRESOURCE,
      },
    }));
  });
}

/** Where a value's meaning is in `MEANINGS`. */
function meaningIndexOf(kind: DetailKind, how: DisguiseHow, reach: number): number {
  return (KINDS.indexOf(kind) * HOWS.length + HOWS.indexOf(how)) * REACHES.length + reach;
}

/**
 * Rules that hold one typed value in a tab: from listed trackers, or from every other site in
 * stricter mode and for passwords. Serials start at `firstSerial`, one a rule.
 */
export function valueRules(
  firstSerial: number,
  tabId: number,
  value: string,
  kind: DetailKind,
  isStrict: boolean,
): NetworkRule[] {
  return holdRules(firstSerial, value, kind, isStrict || kind === "password", { tabIds: [tabId] });
}

/** Rules that pause every session recorder's uploads in a tab, one per recorder company. */
export function recorderRules(firstSerial: number, tabId: number): NetworkRule[] {
  return sessionRecorders().map((recorder, index) => ({
    id: ruleIdOf(firstSerial + index, FIRST_RECORDER_MEANING + index),
    priority: HOLD_PRIORITY,
    action: { type: "block" },
    condition: {
      requestDomains: recorder.domains,
      domainType: "thirdParty",
      tabIds: [tabId],
      resourceTypes: UPLOADS,
    },
  }));
}

/** The tab Chrome gives a request from a worker that several tabs share. */
const NO_TAB = -1;

/**
 * The rule that pauses uploads to listed trackers from a site's pages and workers in a tab, once
 * typing was passed to a worker: nothing can read what a worker sends, so none is let through.
 */
export function workerRule(serial: number, tabId: number, host: string): NetworkRule {
  return {
    id: ruleIdOf(serial, MEANINGS.length - 1),
    priority: HOLD_PRIORITY,
    action: { type: "block" },
    condition: {
      requestDomains: TRACKER_DOMAINS,
      ...(host === ""
        ? { tabIds: [tabId] }
        : { tabIds: [tabId, NO_TAB], initiatorDomains: [host] }),
      requestMethods: ["post", "put", "patch"],
      resourceTypes: UPLOADS,
    },
  };
}

/**
 * Rules for every tab that hold saved details: each address pattern of each detail is held from
 * listed trackers (from every other site in stricter mode) and, outside stricter mode, noted when
 * it goes to any other site. Sign-in and payment services are left out of both, and so are pages
 * from paused sites. None when switched off.
 */
export function savedDetailRules(details: SavedDetails, settings: Settings): NetworkRule[] {
  if (!settings.isOn) {
    return [];
  }
  const pausedSites =
    settings.pausedSites.length > 0 ? { excludedInitiatorDomains: settings.pausedSites } : {};
  const saved = [
    ...details.emails.map((value) => ({ value, kind: "email" as const })),
    ...details.phones.map((value) => ({ value, kind: "phone" as const })),
  ];
  const made: NetworkRule[] = [];
  for (const { value, kind } of saved) {
    made.push(
      ...holdRules(made.length, value, kind, settings.isStrict, {
        excludedRequestDomains: SIGN_IN_AND_PAYMENT_DOMAINS,
        ...pausedSites,
      }),
    );
    if (settings.isStrict) {
      continue;
    }
    for (const { pattern, how } of addressPatternsOf(value, kind)) {
      made.push({
        id: ruleIdOf(made.length, meaningIndexOf(kind, how, NOTED)),
        priority: NOTE_PRIORITY,
        action: { type: "allow" },
        condition: {
          urlFilter: pattern,
          excludedRequestDomains: [...SIGN_IN_AND_PAYMENT_DOMAINS, ...TRACKER_DOMAINS],
          ...pausedSites,
          domainType: "thirdParty",
          resourceTypes: EVERY_SUBRESOURCE,
        },
      });
    }
  }
  return made;
}
