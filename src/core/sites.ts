/**
 * Which site an address belongs to, close enough to tell first parties from third parties without
 * shipping the whole public-suffix list: the last two labels of a host name, or the last three
 * when the second-to-last is a common second-level suffix such as `co.uk` or `com.au`.
 */

/** Second-level suffixes under which a site has three labels (`shop.co.uk`). */
const SECOND_LEVEL_SUFFIXES = new Set([
  "ac",
  "co",
  "com",
  "edu",
  "go",
  "gob",
  "gov",
  "ltd",
  "me",
  "net",
  "ne",
  "or",
  "org",
  "plc",
  "sch",
  "nom",
]);

/** The site a host name belongs to, lowercased, without a trailing dot. */
export function siteOf(hostName: string): string {
  const host = hostName.toLowerCase().replace(/\.$/, "");
  if (/^[\d.]+$/.test(host) || host.includes(":") || !host.includes(".")) {
    return host;
  }
  const labels = host.split(".");
  const secondToLast = labels.at(-2) ?? "";
  const keep =
    labels.length >= 3 &&
    (labels.at(-1) ?? "").length === 2 &&
    SECOND_LEVEL_SUFFIXES.has(secondToLast)
      ? 3
      : 2;
  return labels.slice(-keep).join(".");
}

/** Whether a host is a number rather than a name, as a router's page is: it has no subdomains. */
function isNumericHost(host: string): boolean {
  return /^[\d.]+$/.test(host) || host.startsWith("[");
}

/** Whether two host names belong to different sites. */
export function isThirdParty(destinationHost: string, pageHost: string): boolean {
  return siteOf(destinationHost) !== siteOf(pageHost);
}

/** The name a site goes by in the popup and its pause list: the host without a leading `www.`. */
export function siteNameOf(hostName: string): string {
  return hostName.toLowerCase().replace(/^www\./, "");
}

/** Whether a host is a paused site or inside one. */
export function isInSite(hostName: string, site: string): boolean {
  const host = siteNameOf(hostName);
  return host === site || host.endsWith(`.${site}`);
}

/**
 * The match patterns that leave a paused site alone, for the page guard's registration: the site
 * itself and every subdomain, on any scheme.
 */
export function excludePatternsFor(sites: readonly string[]): string[] {
  return sites.flatMap((site) =>
    isNumericHost(site) ? [`*://${site}/*`] : [`*://${site}/*`, `*://*.${site}/*`],
  );
}
