/**
 * The trackers Not Sent Yet holds typed values from, by company. Compiled by hand from the domains
 * the Leaky Forms study (USENIX Security 2022) saw receiving email addresses before submit, the
 * large advertising, analytics, affiliate and data-broker networks, and the session recorders.
 * A domain covers its subdomains. Facts only, so the list carries no licence.
 */

/** What a tracker does, as the popup's tooltip says it. */
export type TrackerKind =
  | "advertising"
  | "analytics"
  | "data broker"
  | "marketing"
  | "affiliate"
  | "session recorder";

/** One company and the domains it receives data on. */
export interface Tracker {
  readonly company: string;
  readonly kind: TrackerKind;
  readonly domains: readonly string[];
}

/** Every tracker, grouped by company. */
export const TRACKERS: readonly Tracker[] = [
  // Data brokers and identity graphs: the study's largest receivers.
  {
    company: "LiveRamp",
    kind: "data broker",
    domains: ["rlcdn.com", "liveramp.com", "pippio.com"],
  },
  {
    company: "Wunderkind",
    kind: "marketing",
    domains: ["bouncex.net", "bounceexchange.com", "wknd.ai"],
  },
  { company: "Oracle", kind: "data broker", domains: ["bluekai.com", "addthis.com", "bkrtx.com"] },
  { company: "Lotame", kind: "data broker", domains: ["crwdcntrl.net"] },
  { company: "Tapad", kind: "data broker", domains: ["tapad.com"] },
  { company: "ID5", kind: "data broker", domains: ["id5-sync.com"] },
  { company: "TransUnion", kind: "data broker", domains: ["agkn.com"] },
  { company: "Epsilon", kind: "data broker", domains: ["dotomi.com", "conversantmedia.com"] },
  { company: "ZoomInfo", kind: "data broker", domains: ["zoominfo.com", "zi-scripts.com"] },
  { company: "Clearbit", kind: "data broker", domains: ["clearbit.com", "clearbitscripts.com"] },
  { company: "6sense", kind: "data broker", domains: ["6sc.co"] },
  { company: "Demandbase", kind: "data broker", domains: ["demandbase.com"] },
  { company: "Leadfeeder", kind: "data broker", domains: ["lfeeder.com", "leadfeeder.com"] },
  { company: "SecuredVisit", kind: "data broker", domains: ["securedvisit.com"] },
  // Advertising.
  { company: "Meta", kind: "advertising", domains: ["facebook.com", "facebook.net"] },
  {
    company: "Google",
    kind: "advertising",
    domains: [
      "doubleclick.net",
      "googleadservices.com",
      "googlesyndication.com",
      "google-analytics.com",
      "googletagmanager.com",
      "analytics.google.com",
      "googletagservices.com",
    ],
  },
  {
    company: "Microsoft",
    kind: "advertising",
    domains: ["bat.bing.com", "c.bing.com", "bat.bing.net"],
  },
  {
    company: "TikTok",
    kind: "advertising",
    domains: [
      "analytics.tiktok.com",
      "business-api.tiktok.com",
      "analytics-sg.tiktok.com",
      "tiktokw.us",
    ],
  },
  { company: "LinkedIn", kind: "advertising", domains: ["px.ads.linkedin.com", "snap.licdn.com"] },
  {
    company: "X",
    kind: "advertising",
    domains: ["ads-twitter.com", "analytics.twitter.com", "ads-api.x.com"],
  },
  { company: "Pinterest", kind: "advertising", domains: ["ct.pinterest.com", "s.pinimg.com"] },
  { company: "Snap", kind: "advertising", domains: ["tr.snapchat.com", "sc-static.net"] },
  {
    company: "Reddit",
    kind: "advertising",
    domains: ["alb.reddit.com", "pixel-config.reddit.com"],
  },
  { company: "Quora", kind: "advertising", domains: ["q.quora.com"] },
  { company: "Amazon Ads", kind: "advertising", domains: ["amazon-adsystem.com"] },
  { company: "Taboola", kind: "advertising", domains: ["taboola.com", "taboolasyndication.com"] },
  { company: "Outbrain", kind: "advertising", domains: ["outbrain.com", "outbrainimg.com"] },
  { company: "Criteo", kind: "advertising", domains: ["criteo.com", "criteo.net"] },
  { company: "AdRoll", kind: "advertising", domains: ["adroll.com"] },
  {
    company: "Yandex",
    kind: "advertising",
    domains: ["an.yandex.ru", "yandexadexchange.net", "adfox.ru"],
  },
  { company: "The Trade Desk", kind: "advertising", domains: ["adsrvr.org"] },
  { company: "Xandr", kind: "advertising", domains: ["adnxs.com"] },
  { company: "PubMatic", kind: "advertising", domains: ["pubmatic.com"] },
  { company: "Magnite", kind: "advertising", domains: ["rubiconproject.com"] },
  { company: "OpenX", kind: "advertising", domains: ["openx.net"] },
  { company: "Index Exchange", kind: "advertising", domains: ["casalemedia.com"] },
  { company: "MediaMath", kind: "advertising", domains: ["mathtag.com"] },
  { company: "Quantcast", kind: "advertising", domains: ["quantserve.com", "quantcount.com"] },
  { company: "StackAdapt", kind: "advertising", domains: ["srv.stackadapt.com"] },
  // Analytics and marketing automation.
  {
    company: "Adobe",
    kind: "analytics",
    domains: [
      "demdex.net",
      "omtrdc.net",
      "2o7.net",
      "everesttech.net",
      "adobedtm.com",
      "bizible.com",
      "marketo.net",
      "mktoresp.com",
      "marketo.com",
    ],
  },
  {
    company: "Salesforce",
    kind: "marketing",
    domains: ["pardot.com", "evergage.com", "exacttarget.com", "krxd.net"],
  },
  {
    company: "HubSpot",
    kind: "marketing",
    domains: [
      "track.hubspot.com",
      "hs-analytics.net",
      "hs-scripts.com",
      "hscollectedforms.net",
      "hs-banner.com",
    ],
  },
  { company: "Klaviyo", kind: "marketing", domains: ["klaviyo.com"] },
  { company: "Attentive", kind: "marketing", domains: ["attn.tv", "attentivemobile.com"] },
  { company: "Listrak", kind: "marketing", domains: ["listrak.com", "listrakbi.com"] },
  { company: "Bluecore", kind: "marketing", domains: ["bluecore.com", "bluecore.app"] },
  { company: "Cordial", kind: "marketing", domains: ["cordial.io"] },
  { company: "Braze", kind: "marketing", domains: ["braze.com", "braze.eu"] },
  { company: "Customer.io", kind: "marketing", domains: ["customer.io"] },
  { company: "Iterable", kind: "marketing", domains: ["iterable.com"] },
  { company: "Sailthru", kind: "marketing", domains: ["sailthru.com", "sail-horizon.com"] },
  { company: "ActiveCampaign", kind: "marketing", domains: ["trackcmp.net"] },
  { company: "Bloomreach", kind: "marketing", domains: ["exponea.com"] },
  { company: "BlueConic", kind: "marketing", domains: ["blueconic.net"] },
  { company: "Dynamic Yield", kind: "marketing", domains: ["dynamicyield.com"] },
  { company: "Mailchimp", kind: "marketing", domains: ["chimpstatic.com"] },
  { company: "Omnisend", kind: "marketing", domains: ["omnisnippet1.com", "omnisrc.com"] },
  {
    company: "Segment",
    kind: "analytics",
    domains: ["segment.io", "segment.com", "segmentapis.com"],
  },
  { company: "Mixpanel", kind: "analytics", domains: ["mixpanel.com", "mxpnl.com"] },
  { company: "Amplitude", kind: "analytics", domains: ["amplitude.com"] },
  { company: "Heap", kind: "analytics", domains: ["heapanalytics.com", "heap.io"] },
  { company: "Optimizely", kind: "analytics", domains: ["optimizely.com"] },
  { company: "VWO", kind: "analytics", domains: ["visualwebsiteoptimizer.com", "wingify.com"] },
  { company: "AB Tasty", kind: "analytics", domains: ["abtasty.com"] },
  { company: "Comscore", kind: "analytics", domains: ["scorecardresearch.com"] },
  { company: "Nielsen", kind: "analytics", domains: ["imrworldwide.com"] },
  { company: "Permutive", kind: "analytics", domains: ["permutive.com", "permutive.app"] },
  { company: "Tealium", kind: "analytics", domains: ["tealiumiq.com"] },
  { company: "Snowplow", kind: "analytics", domains: ["snplow.net"] },
  // Affiliate networks.
  { company: "Awin", kind: "affiliate", domains: ["awin1.com", "zenaps.com", "dwin1.com"] },
  {
    company: "CJ",
    kind: "affiliate",
    domains: [
      "emjcd.com",
      "anrdoezrs.net",
      "dpbolvw.net",
      "jdoqocy.com",
      "kqzyfj.com",
      "tkqlhce.com",
    ],
  },
  { company: "Rakuten", kind: "affiliate", domains: ["linksynergy.com"] },
  { company: "Impact", kind: "affiliate", domains: ["impactradius-event.com", "impactcdn.com"] },
  {
    company: "ShareASale",
    kind: "affiliate",
    domains: ["shareasale.com", "shareasale-analytics.com"],
  },
  { company: "Partnerize", kind: "affiliate", domains: ["prf.hn"] },
  { company: "Skimlinks", kind: "affiliate", domains: ["skimresources.com"] },
  { company: "Sovrn", kind: "affiliate", domains: ["viglink.com"] },
  // Session recorders: their uploads are paused while a form has unsent typing.
  { company: "Hotjar", kind: "session recorder", domains: ["hotjar.com", "hotjar.io"] },
  { company: "FullStory", kind: "session recorder", domains: ["fullstory.com"] },
  { company: "Microsoft Clarity", kind: "session recorder", domains: ["clarity.ms"] },
  {
    company: "Yandex Metrica",
    kind: "session recorder",
    domains: ["mc.yandex.ru", "mc.yandex.com", "mc.webvisor.org"],
  },
  { company: "Mouseflow", kind: "session recorder", domains: ["mouseflow.com"] },
  { company: "Smartlook", kind: "session recorder", domains: ["smartlook.com", "smartlook.cloud"] },
  {
    company: "LogRocket",
    kind: "session recorder",
    domains: ["logrocket.com", "lr-ingest.io", "lr-in.com", "lr-in-prod.com", "lr-ingest.com"],
  },
  {
    company: "Contentsquare",
    kind: "session recorder",
    domains: ["contentsquare.net", "contentsquare.com", "clicktale.net"],
  },
  { company: "Quantum Metric", kind: "session recorder", domains: ["quantummetric.com"] },
  {
    company: "Glassbox",
    kind: "session recorder",
    domains: ["glassboxdigital.io", "glassboxcdn.com"],
  },
  { company: "Decibel", kind: "session recorder", domains: ["decibelinsight.net"] },
  { company: "Inspectlet", kind: "session recorder", domains: ["inspectlet.com"] },
  {
    company: "Lucky Orange",
    kind: "session recorder",
    domains: ["luckyorange.com", "luckyorange.net"],
  },
  { company: "Crazy Egg", kind: "session recorder", domains: ["crazyegg.com"] },
  { company: "PostHog", kind: "session recorder", domains: ["posthog.com"] },
  { company: "SessionCam", kind: "session recorder", domains: ["sessioncam.com"] },
];

/** Every listed domain's tracker. */
const TRACKER_BY_DOMAIN = new Map(
  TRACKERS.flatMap((tracker) => tracker.domains.map((domain) => [domain, tracker] as const)),
);

/** The tracker a host name belongs to, or null: the most specific domain wins. */
export function trackerFor(hostName: string): Tracker | null {
  let domain = hostName.toLowerCase().replace(/\.$/, "");
  while (domain !== "") {
    const tracker = TRACKER_BY_DOMAIN.get(domain);
    if (tracker !== undefined) {
      return tracker;
    }
    const dot = domain.indexOf(".");
    domain = dot < 0 ? "" : domain.slice(dot + 1);
  }
  return null;
}

/**
 * Paths where Google's ad tag sends to google.com itself, a host too useful (maps, sign-in,
 * reCAPTCHA) to list whole.
 */
export const GOOGLE_AD_PATHS = ["/pagead/", "/ccm/"] as const;

/** The tracker behind a request's address: by host, or by Google's own ad paths. */
export function trackerAt(address: URL): Tracker | null {
  const isGoogleAds =
    /^(www\.)?google\.[a-z.]+$/.test(address.hostname) &&
    GOOGLE_AD_PATHS.some((path) => address.pathname.startsWith(path));
  return trackerFor(isGoogleAds ? "doubleclick.net" : address.hostname);
}

/**
 * Trackers served from the site's own address, told by the shape of what their scripts send:
 * Google's tag through a site's own server, Meta's pixel address, Adobe Analytics and Snowplow.
 */
const RELAYED_TRACKERS: readonly { company: string; path: RegExp; query?: RegExp }[] = [
  { company: "Google", path: /\/g\/collect$/, query: /[?&]tid=G-/ },
  { company: "Google", path: /\/(pagead|ccm)\/(form-data|collect|conversion|1p-)/ },
  { company: "Meta", path: /\/tr\/?$/, query: /[?&]id=\d+&.*\bev=|[?&]ev=.*&id=\d+/ },
  { company: "Adobe", path: /\/b\/ss\/[^/]+\/\d/ },
  { company: "Snowplow", path: /\/com\.snowplowanalytics\.snowplow\/tp\d$/ },
];

/** The tracker whose sends a request to any address, the site's own too, has the shape of. */
export function relayedTrackerAt(address: URL): Tracker | null {
  const relayed = RELAYED_TRACKERS.find(
    ({ path, query }) =>
      path.test(address.pathname) && (query === undefined || query.test(address.search)),
  );
  return relayed === undefined
    ? null
    : { company: relayed.company, kind: "analytics", domains: [address.hostname] };
}

/** Every listed domain, for Chrome's network rules. */
export function allTrackerDomains(): string[] {
  return TRACKERS.flatMap((tracker) => [...tracker.domains]);
}

/** The session recorders, for the rules that pause their uploads. */
export function sessionRecorders(): Tracker[] {
  return TRACKERS.filter((tracker) => tracker.kind === "session recorder");
}

/**
 * Sign-in and payment services, which may need a person's email address or phone number to work
 * (a sign-in hint, a receipt): saved details are never held from them, nor flagged.
 */
export const SIGN_IN_AND_PAYMENT_DOMAINS: readonly string[] = [
  "accounts.google.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebaseapp.com",
  "login.microsoftonline.com",
  "login.microsoft.com",
  "login.live.com",
  "appleid.apple.com",
  "idmsa.apple.com",
  "login.yahoo.com",
  "github.com",
  "auth0.com",
  "okta.com",
  "oktapreview.com",
  "onelogin.com",
  "amazoncognito.com",
  "clerk.com",
  "clerk.accounts.dev",
  "stytch.com",
  "workos.com",
  "stripe.com",
  "stripe.network",
  "paypal.com",
  "braintreegateway.com",
  "braintree-api.com",
  "adyen.com",
  "adyenpayments.com",
  "shop.app",
  "accounts.shopify.com",
];
