/**
 * Whether a request should be held: it goes to another site, that site is a known tracker (or any
 * other site, in stricter mode, or for a password), and it carries something you typed and have
 * not submitted. Requests to the page's own site are never held.
 */
import type { DetailKind } from "./disguises.ts";
import { isThirdParty, siteOf } from "./sites.ts";
import { type TrackerKind, trackerFor } from "./trackers.ts";
import type { FoundValue, TypedMemory } from "./typed-memory.ts";

/** Only passwords are held from sites that are not trackers, unless stricter mode is on. */
const PASSWORDS_ONLY: ReadonlySet<DetailKind> = new Set(["password"]);

/** A request that was held, as the popup and the page note describe it. */
export interface Hold extends FoundValue {
  /** The company, or the site when it is not a listed tracker. */
  readonly company: string;
  /** The site the request was going to. */
  readonly site: string;
  readonly trackerKind: TrackerKind | null;
}

/** The address a request goes to, or null when it is not a web address. */
export function destinationOf(address: string, pageAddress: string): URL | null {
  try {
    const url = new URL(address, pageAddress);
    return /^(https?|wss?):$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

/**
 * Decide on one request: the hold, or null to let it go. `pieces` are the request's address and
 * whatever of its body could be read as text.
 */
export function holdFor(
  destination: URL,
  pageHost: string,
  pieces: readonly string[],
  memory: TypedMemory,
  isStrict: boolean,
): Hold | null {
  if (!memory.isHolding || !isThirdParty(destination.hostname, pageHost)) {
    return null;
  }
  const tracker = trackerFor(destination.hostname);
  if (tracker === null && !isStrict && !memory.isHoldingPassword) {
    return null;
  }
  const kinds = tracker !== null || isStrict ? undefined : PASSWORDS_ONLY;
  const found = memory.findIn(pieces, kinds);
  if (found === null) {
    return null;
  }
  const site = siteOf(destination.hostname);
  return {
    ...found,
    company: tracker?.tracker.company ?? site,
    site,
    trackerKind: tracker?.tracker.kind ?? null,
  };
}
