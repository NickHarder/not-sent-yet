/** Which requests are held: trackers, every other site in stricter mode, passwords, never the page's own site. */
import { describe, expect, it } from "vitest";

import { destinationOf, holdFor } from "../src/core/hold-rules.ts";
import { TypedMemory } from "../src/core/typed-memory.ts";

/** A memory holding an email address and a password typed on a shop. */
function memory(): TypedMemory {
  const typed = new TypedMemory();
  typed.remember("1", "signup", "email", "jane@example.com");
  typed.remember("2", "signup", "password", "correct horse");
  return typed;
}

/** Decide on a request to an address carrying a body, from shop.example. */
function decide(address: string, body: string, isStrict = false) {
  const destination = destinationOf(address, "https://shop.example/signup");
  if (destination === null) {
    throw new Error("not a web address");
  }
  return holdFor(destination, "shop.example", [destination.href, body], memory(), isStrict);
}

describe("holdFor", () => {
  it("holds a typed email going to a listed tracker, naming the company", () => {
    expect(decide("https://idsync.rlcdn.com/1.gif?e=jane%40example.com", "")).toEqual({
      kind: "email",
      how: "as typed",
      company: "LiveRamp",
      site: "rlcdn.com",
      trackerKind: "data broker",
    });
  });

  it("lets the page's own site have it", () => {
    expect(decide("https://api.shop.example/check-email", "jane@example.com")).toBeNull();
  });

  it("lets an unlisted site have an email, unless stricter mode is on", () => {
    expect(decide("https://maps.example-geo.com/autocomplete", "jane@example.com")).toBeNull();
    expect(
      decide("https://maps.example-geo.com/autocomplete", "jane@example.com", true)?.company,
    ).toBe("example-geo.com");
  });

  it("holds a password from every other site", () => {
    expect(decide("https://collector.example-cdn.net/x", "pw=correct+horse")?.kind).toBe(
      "password",
    );
  });

  it("lets requests without a typed value go", () => {
    expect(decide("https://www.google-analytics.com/g/collect?en=page_view", "")).toBeNull();
  });
});

describe("destinationOf", () => {
  it("resolves relative addresses and refuses non-web ones", () => {
    expect(destinationOf("/a", "https://shop.example/x")?.href).toBe("https://shop.example/a");
    expect(destinationOf("data:text/plain,hi", "https://shop.example/x")).toBeNull();
    expect(destinationOf("wss://ws.hotjar.com/api", "https://shop.example/x")?.hostname).toBe(
      "ws.hotjar.com",
    );
  });
});
