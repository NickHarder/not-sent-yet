/**
 * What the popup shows for a tab, worked out from the service worker's state for it and from the
 * network rules Chrome says matched there, so it is tested without a browser.
 */
import type { HiddenDetail } from "./core/hidden-fields.ts";
import { meaningOfRule, type RuleMeaning } from "./core/network-rules.ts";
import { siteNameOf } from "./core/sites.ts";
import {
  entryDetailWords,
  entryWhoWords,
  type HeldEntry,
  hiddenLineWords,
  notedWords,
  type TabStanding,
  tabWords,
  totalWords,
} from "./core/wording.ts";
import type { PageStatus } from "./messages.ts";

/** A matched network rule, as `chrome.declarativeNetRequest.getMatchedRules` reports it. */
export interface MatchedRule {
  readonly ruleId: number;
  readonly timeStamp: number;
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
  /** Saved details let through to a site that isn't a known tracker, in words; empty when none. */
  readonly notedLine: string;
  /** The hidden fields that were emptied, in words; empty when none are. */
  readonly hiddenLine: string;
  /** Whether to offer a reload, because the page can't hold anything until then. */
  readonly needsReload: boolean;
}

/** Most lines listed; the headline still counts them all. */
export const MOST_LINES = 8;

/** Matched rules since a moment, with their meanings. */
function matchesSince(
  startedAt: number,
  matched: readonly MatchedRule[],
): { at: number; meaning: RuleMeaning }[] {
  return matched.flatMap(({ ruleId, timeStamp }) => {
    const meaning = timeStamp >= startedAt ? meaningOfRule(ruleId) : undefined;
    return meaning === undefined ? [] : [{ at: timeStamp, meaning }];
  });
}

/** A page's held sends, the guard's and the network rules', newest first. */
export function heldEntries(
  held: readonly HeldEntry[],
  matched: readonly MatchedRule[],
  startedAt: number,
): HeldEntry[] {
  const fromRules: HeldEntry[] = matchesSince(startedAt, matched)
    .filter(({ meaning }) => meaning.isNoted !== true)
    .map(({ at, meaning: { kind, how, company } }) => ({
      kind,
      how,
      company,
      site: "",
      at,
      count: 1,
    }));
  return [...held.filter((entry) => entry.at >= startedAt), ...fromRules].sort(
    (first, second) => second.at - first.at,
  );
}

/** How many sends these entries stand for. */
export function countOf(entries: readonly HeldEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.count, 0);
}

/** The popup's line about saved details let through on this page; empty when none were. */
export function notedLineOf(matched: readonly MatchedRule[], startedAt: number): string {
  const noted = matchesSince(startedAt, matched).filter(({ meaning }) => meaning.isNoted === true);
  return notedWords(
    noted.map(({ meaning }) => meaning.kind),
    noted.length,
  );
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
      groups.set(key, { newest: entry, count: entry.count });
    } else {
      group.count += entry.count;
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

/** Hosts Chrome runs no extension's scripts on. */
const CLOSED_HOSTS = new Set(["chromewebstore.google.com", "chrome.google.com"]);

/** The popup for a tab at an address, with the settings and the lifetime total. */
export function popupView(options: {
  readonly address: string | null;
  /** What the page guard held in the tab. */
  readonly held: readonly HeldEntry[];
  readonly matched: readonly MatchedRule[];
  /** What the hidden fields held that are emptied now. */
  readonly hidden: readonly HiddenDetail[];
  /** The page's own answer; null when Not Sent Yet isn't running in it. */
  readonly status: PageStatus | null;
  readonly isOn: boolean;
  readonly isPaused: boolean;
  readonly total: number;
  readonly locale?: string;
}): PopupView {
  const { address, status, isOn, isPaused } = options;
  const url = address === null ? null : URL.parse(address);
  const isWebPage = url !== null && /^https?:$/.test(url.protocol);
  let standing: TabStanding = "holding";
  if (!isWebPage) {
    standing = "not a web page";
  } else if (CLOSED_HOSTS.has(url.hostname)) {
    standing = "closed to extensions";
  } else if (!isOn) {
    standing = "off";
  } else if (isPaused) {
    standing = "paused";
  } else if (status === null || status.needsReload) {
    standing = "needs reload";
  }
  const site = isWebPage && standing !== "closed to extensions" ? siteNameOf(url.hostname) : null;
  const startedAt = status?.startedAt ?? Number.POSITIVE_INFINITY;
  const entries =
    standing === "holding" ? heldEntries(options.held, options.matched, startedAt) : [];
  return {
    ...tabWords(standing, site ?? "", countOf(entries)),
    site,
    lines: linesOf(entries, options.locale).slice(0, MOST_LINES),
    totalLine: totalWords(options.total),
    notedLine: standing === "holding" ? notedLineOf(options.matched, startedAt) : "",
    hiddenLine: standing === "holding" ? hiddenLineWords(options.hidden) : "",
    needsReload: standing === "needs reload",
  };
}
