/**
 * What the popup shows for a tab, worked out from the service worker's state for it and from the
 * network rules Chrome says matched there, so it is tested without a browser.
 */
import type { RuleMeaning } from "./core/network-rules.ts";
import { siteNameOf } from "./core/sites.ts";
import {
  entryDetailWords,
  entryWhoWords,
  type HeldEntry,
  tabHeadline,
  tabSubline,
  totalWords,
} from "./core/wording.ts";

/** A matched network rule, as `chrome.declarativeNetRequest.getMatchedRules` reports it. */
export interface MatchedRule {
  readonly ruleId: number;
  readonly timeStamp: number;
}

/** The part of a tab's state the popup reads. */
export interface TabStateForPopup {
  readonly held: readonly HeldEntry[];
  readonly meanings: Readonly<Record<string, RuleMeaning>>;
  readonly startedAt: number;
}

/** One line of the popup's list: every send of one detail to one company, the newest first. */
export interface PopupLine {
  readonly detail: string;
  readonly who: string;
  /** The site the sends were going to, for the line's tooltip; empty when not known. */
  readonly site: string;
}

/** Everything the popup draws. */
export interface PopupView {
  readonly headline: string;
  readonly subline: string;
  readonly lines: readonly PopupLine[];
  readonly totalLine: string;
  /** The tab's site, or null when the tab is not a web page. */
  readonly site: string | null;
}

/** Most lines listed; the headline still counts them all. */
export const MOST_LINES = 8;

/** The held sends of a tab, the guard's and the network rules', newest first. */
export function heldEntries(
  state: TabStateForPopup | null,
  matched: readonly MatchedRule[],
): HeldEntry[] {
  if (state === null) {
    return [];
  }
  const fromRules: HeldEntry[] = matched
    .filter((match) => match.timeStamp >= state.startedAt)
    .flatMap((match) => {
      const meaning = state.meanings[String(match.ruleId)];
      return meaning === undefined
        ? []
        : [
            {
              kind: meaning.kind,
              how: meaning.how,
              company: meaning.company,
              site: "",
              at: match.timeStamp,
            },
          ];
    });
  return [...state.held, ...fromRules].sort((first, second) => second.at - first.at);
}

/**
 * Group held sends into lines, one per detail and company, in the order of each group's newest
 * send: "Email address · LiveRamp, 3 times", or the time when there was one.
 */
export function linesOf(entries: readonly HeldEntry[], locale?: string): PopupLine[] {
  const groups = new Map<string, { newest: HeldEntry; count: number }>();
  for (const entry of entries) {
    const key = `${entryDetailWords(entry)}\u0000${entry.company}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { newest: entry, count: 1 });
    } else {
      group.count += 1;
      if (entry.at > group.newest.at) {
        group.newest = entry;
      }
    }
  }
  return [...groups.values()]
    .sort((first, second) => second.newest.at - first.newest.at)
    .map(({ newest, count }) => ({
      detail: entryDetailWords(newest),
      who: count === 1 ? entryWhoWords(newest, locale) : `${newest.company}, ${count} times`,
      site: newest.site,
    }));
}

/** The popup for a tab at an address, with the settings and the lifetime total. */
export function popupView(options: {
  readonly address: string | null;
  readonly state: TabStateForPopup | null;
  readonly matched: readonly MatchedRule[];
  readonly isOn: boolean;
  readonly isPaused: boolean;
  readonly total: number;
  readonly locale?: string;
}): PopupView {
  let site: string | null = null;
  if (options.address !== null) {
    try {
      const url = new URL(options.address);
      site = /^https?:$/.test(url.protocol) ? siteNameOf(url.hostname) : null;
    } catch {
      site = null;
    }
  }
  const entries = site === null ? [] : heldEntries(options.state, options.matched);
  return {
    site,
    headline: tabHeadline(site, entries.length),
    subline: site === null ? "" : tabSubline(entries.length, options.isPaused, options.isOn),
    lines: linesOf(entries, options.locale).slice(0, MOST_LINES),
    totalLine: totalWords(options.total),
  };
}
