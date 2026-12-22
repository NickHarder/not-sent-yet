/**
 * Whether a request should be held: it goes to another site, that site is a known tracker (or any
 * other site, in stricter mode, or for a password), and it carries something you typed and have
 * not submitted. Requests to the page's own site are never held.
 */
import type { DetailKind } from "./disguises.ts";
import { isThirdParty, siteOf } from "./sites.ts";
import { type Tracker, trackerAt } from "./trackers.ts";
import type { FoundValue, TypedMemory } from "./typed-memory.ts";

/** Only passwords are held from sites that are not trackers, unless stricter mode is on. */
const PASSWORDS_ONLY: ReadonlySet<DetailKind> = new Set(["password"]);

/** A request that was held, as the popup and the page note describe it. */
export interface Hold extends FoundValue {
  /** The company, or the site when it is not a listed tracker. */
  readonly company: string;
  /** The site the request was going to. */
  readonly site: string;
}

/** What deciding on a request needs from the memory of typed values. */
export type TypedMemoryReader = Pick<TypedMemory, "isHolding" | "isHoldingPassword" | "findIn">;

/** A request worth reading: where it goes, whose tracker that is, and the kinds to look for. */
export interface Suspect {
  readonly address: URL;
  readonly tracker: Tracker | null;
  readonly kinds: ReadonlySet<DetailKind> | undefined;
}

/** An address resolved against the page's, or null when it isn't one. */
function parsedAddress(address: string, pageAddress: string): URL | null {
  try {
    return new URL(address, pageAddress);
  } catch {
    return null;
  }
}

/**
 * Whether a request to an address could be held at all, before its body is read: null lets it go
 * untouched, as for the page's own site.
 */
export function suspectAt(
  address: string,
  pageAddress: string,
  pageHost: string,
  memory: TypedMemoryReader,
  isStrict: boolean,
): Suspect | null {
  if (!memory.isHolding || /^(data|blob):/i.test(address)) {
    return null;
  }
  const url = parsedAddress(address, pageAddress);
  if (
    url === null ||
    !/^(https?|wss?):$/.test(url.protocol) ||
    !isThirdParty(url.hostname, pageHost)
  ) {
    return null;
  }
  const tracker = trackerAt(url);
  if (tracker === null && !isStrict && !memory.isHoldingPassword) {
    return null;
  }
  return {
    address: url,
    tracker,
    kinds: tracker !== null || isStrict ? undefined : PASSWORDS_ONLY,
  };
}

/** The hold for a suspect request with a body, or null when it carries nothing typed. */
export function holdFor(suspect: Suspect, body: string, memory: TypedMemoryReader): Hold | null {
  const found = memory.findIn([suspect.address.href, body], suspect.kinds);
  if (found === null) {
    return null;
  }
  const site = siteOf(suspect.address.hostname);
  return { ...found, company: suspect.tracker?.company ?? site, site };
}
