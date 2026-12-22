/** Which requests are held: trackers, every other site in stricter mode, passwords, never the page's own site. */
import { describe, expect, it } from "vitest";

import { holdFor, suspectAt } from "../src/core/hold-rules.ts";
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
  const typed = memory();
  const suspect = suspectAt(address, "https://shop.example/x", "shop.example", typed, isStrict);
  return suspect === null ? null : holdFor(suspect, body, typed);
}

describe("holdFor", () => {
  it("holds a typed email going to a listed tracker, naming the company", () => {
    expect(decide("https://idsync.rlcdn.com/1.gif?e=jane%40example.com", "")).toEqual({
      kind: "email",
      how: "as typed",
      company: "LiveRamp",
      site: "rlcdn.com",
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

  it("holds from Google's ad paths on google.com, and leaves the rest of it alone", () => {
    const path = "ccm/form-data/1?em=jane%40example.com";
    expect(decide(`https://www.google.com/${path}`, "")?.company).toBe("Google");
    expect(decide(`https://www.google.co.uk/${path}`, "")?.company).toBe("Google");
    expect(decide("https://www.google.com/maps?q=jane%40example.com", "")).toBeNull();
  });

  it("lets requests without a typed value go", () => {
    expect(decide("https://www.google-analytics.com/g/collect?en=page_view", "")).toBeNull();
  });
});

describe("suspectAt", () => {
  /** What is suspected about an address when an email is typed. */
  const suspectOf = (address: string) => {
    const typed = new TypedMemory();
    typed.remember("1", "signup", "email", "jane@example.com");
    return suspectAt(address, "https://shop.example/x", "shop.example", typed, false);
  };

  it("passes what can't be held without reading its body", () => {
    expect(suspectOf("/a")).toBeNull();
    expect(suspectOf("data:text/plain,hi")).toBeNull();
    expect(suspectOf("https://")).toBeNull();
    expect(suspectOf("https://cdn.example.net/app.js")).toBeNull();
    expect(suspectOf("wss://ws.hotjar.com/api")?.tracker?.company).toBe("Hotjar");
  });
});
