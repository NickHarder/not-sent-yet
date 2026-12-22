/**
 * The settings people change, as kept in `chrome.storage.local`, and how a stored value is read
 * back when it may be missing or from an older version.
 */

import { isInSite } from "./sites.ts";

/** Where the settings are kept. */
export const SETTINGS_KEY = "settings";

/** Where the count of every send held since install is kept. */
export const TOTAL_KEY = "total";

/** The settings. */
export interface Settings {
  /** Hold typed values at all. */
  readonly isOn: boolean;
  /** Hold typed values from every other site, not only known trackers. */
  readonly isStrict: boolean;
  /** Show the short note on a page the first time something is held there. */
  readonly showsPageNote: boolean;
  /** Empty the fields autofill filled in that the person can't see. */
  readonly emptiesHiddenFields: boolean;
  /** Sites (host names without `www.`) where nothing is held. */
  readonly pausedSites: readonly string[];
}

/** The settings on install. */
export const DEFAULT_SETTINGS: Settings = {
  isOn: true,
  isStrict: false,
  showsPageNote: true,
  emptiesHiddenFields: true,
  pausedSites: [],
};

/** Read stored settings, filling anything missing or malformed with the default. */
export function settingsFrom(stored: unknown): Settings {
  if (typeof stored !== "object" || stored === null) {
    return DEFAULT_SETTINGS;
  }
  const record = stored as Record<string, unknown>;
  const pausedSites = Array.isArray(record.pausedSites)
    ? record.pausedSites.filter((site): site is string => typeof site === "string" && site !== "")
    : DEFAULT_SETTINGS.pausedSites;
  return {
    isOn: typeof record.isOn === "boolean" ? record.isOn : DEFAULT_SETTINGS.isOn,
    isStrict: typeof record.isStrict === "boolean" ? record.isStrict : DEFAULT_SETTINGS.isStrict,
    showsPageNote:
      typeof record.showsPageNote === "boolean"
        ? record.showsPageNote
        : DEFAULT_SETTINGS.showsPageNote,
    emptiesHiddenFields:
      typeof record.emptiesHiddenFields === "boolean"
        ? record.emptiesHiddenFields
        : DEFAULT_SETTINGS.emptiesHiddenFields,
    pausedSites: [...new Set(pausedSites)].sort(),
  };
}

/** The settings with a site paused, or resumed along with any wider site that covers it. */
export function withSitePaused(settings: Settings, site: string, isPaused: boolean): Settings {
  const others = settings.pausedSites.filter((paused) =>
    isPaused ? paused !== site : !isInSite(site, paused),
  );
  return { ...settings, pausedSites: isPaused ? [...others, site].sort() : others };
}

/** Read the stored total, zero when missing. */
export function totalFrom(stored: unknown): number {
  return typeof stored === "number" && Number.isFinite(stored) && stored >= 0
    ? Math.floor(stored)
    : 0;
}
