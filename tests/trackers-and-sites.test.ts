/** The tracker list's lookups, and telling sites apart. */
import { describe, expect, it } from "vitest";

import {
  excludePatternsFor,
  isInSite,
  isThirdParty,
  siteNameOf,
  siteOf,
} from "../src/core/sites.ts";
import { allTrackerDomains, sessionRecorders, TRACKERS, trackerFor } from "../src/core/trackers.ts";

describe("trackerFor", () => {
  it("finds a tracker by domain and subdomain, the most specific first", () => {
    expect(trackerFor("idsync.rlcdn.com")?.company).toBe("LiveRamp");
    expect(trackerFor("mc.yandex.ru")?.company).toBe("Yandex Metrica");
    expect(trackerFor("an.yandex.ru")?.company).toBe("Yandex");
    // Map and address suggestions, which a form needs while you type.
    expect(trackerFor("suggest-maps.yandex.ru")).toBeNull();
    expect(trackerFor("forms.hubspot.com")).toBeNull();
    expect(trackerFor("www.facebook.com")?.company).toBe("Meta");
    expect(trackerFor("notfacebook.com")).toBeNull();
    expect(trackerFor("example.com")).toBeNull();
  });

  it("lists each domain once, in lowercase, with no scheme or path", () => {
    const domains = allTrackerDomains();
    expect(new Set(domains).size).toBe(domains.length);
    for (const domain of domains) {
      expect(domain).toMatch(/^[a-z0-9.-]+\.[a-z]{2,}$/);
    }
    expect(TRACKERS.length).toBeGreaterThan(60);
  });

  it("includes the study's main receivers and the session recorders", () => {
    for (const host of [
      "rlcdn.com",
      "taboola.com",
      "fullstory.com",
      "bizible.com",
      "bouncex.net",
      "awin1.com",
      "adroll.com",
    ]) {
      expect(trackerFor(host)).not.toBeNull();
    }
    expect(sessionRecorders().map((recorder) => recorder.company)).toContain("Hotjar");
  });
});

describe("sites", () => {
  it("keeps the last two labels, or three under a second-level suffix", () => {
    expect(siteOf("a.b.shop.example")).toBe("shop.example");
    expect(siteOf("www.shop.co.uk")).toBe("shop.co.uk");
    expect(siteOf("localhost")).toBe("localhost");
    expect(siteOf("127.0.0.1")).toBe("127.0.0.1");
  });

  it("tells third parties apart", () => {
    expect(isThirdParty("cdn.shop.example", "www.shop.example")).toBe(false);
    expect(isThirdParty("idsync.rlcdn.com", "www.shop.example")).toBe(true);
  });

  it("leaves out subdomain patterns for a numeric host, which Chrome refuses", () => {
    expect(excludePatternsFor(["192.168.1.1", "[::1]"])).toEqual([
      "*://192.168.1.1/*",
      "*://[::1]/*",
    ]);
  });

  it("names and matches paused sites", () => {
    expect(siteNameOf("WWW.Shop.Example")).toBe("shop.example");
    expect(isInSite("checkout.shop.example", "shop.example")).toBe(true);
    expect(isInSite("othershop.example", "shop.example")).toBe(false);
    expect(excludePatternsFor(["shop.example"])).toEqual([
      "*://shop.example/*",
      "*://*.shop.example/*",
    ]);
  });
});
