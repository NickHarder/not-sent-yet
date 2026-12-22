/** Checking messages before they are trusted, and reading settings back. */
import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, settingsFrom, totalFrom, withSitePaused } from "../src/core/settings.ts";
import { contentMessageFrom, heldMessageFrom, showNoteMessageFrom } from "../src/messages.ts";

describe("messages", () => {
  it("accepts well-formed messages and refuses the rest", () => {
    expect(contentMessageFrom({ type: "active", isActive: false })).toEqual({
      type: "active",
      isActive: false,
    });
    expect(
      contentMessageFrom({
        type: "typed",
        fieldKey: "1",
        formKey: "2",
        kind: "email",
        value: "a@b.co",
      })?.type,
    ).toBe("typed");
    expect(
      contentMessageFrom({
        type: "typed",
        fieldKey: "1",
        formKey: "2",
        kind: "secret",
        value: "x",
      }),
    ).toBeNull();
    expect(
      contentMessageFrom({
        type: "typed",
        fieldKey: "1",
        formKey: "2",
        kind: "text",
        value: "x".repeat(5000),
      }),
    ).toBeNull();
    expect(contentMessageFrom({ type: "nope" })).toBeNull();
    expect(contentMessageFrom("typed")).toBeNull();
  });

  it("checks hold reports from the page", () => {
    expect(
      heldMessageFrom({
        kind: "email",
        how: "hashed",
        company: "Meta",
        site: "facebook.com",
        channel: "fetch",
      }),
    ).toEqual({
      type: "held",
      kind: "email",
      how: "hashed",
      company: "Meta",
      site: "facebook.com",
      count: 1,
    });
    expect(heldMessageFrom({ kind: "email", how: "rot13", company: "Meta", site: "x" })).toBeNull();
    expect(heldMessageFrom({ kind: "email", how: "hashed", company: "", site: "x" })).toBeNull();
  });

  it("checks the note request", () => {
    expect(
      showNoteMessageFrom({ type: "show-note", kind: "typing", company: "Hotjar" })?.company,
    ).toBe("Hotjar");
    expect(showNoteMessageFrom({ type: "show-note", kind: "money", company: "Hotjar" })).toBeNull();
  });
});

describe("settings", () => {
  it("fills missing or malformed settings with the defaults", () => {
    expect(settingsFrom(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(
      settingsFrom({ isOn: "yes", pausedSites: ["b.example", 3, "a.example", "a.example"] }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      pausedSites: ["a.example", "b.example"],
    });
  });

  it("pauses and resumes a site", () => {
    const paused = withSitePaused(DEFAULT_SETTINGS, "shop.example", true);
    expect(paused.pausedSites).toEqual(["shop.example"]);
    expect(withSitePaused(paused, "shop.example", false).pausedSites).toEqual([]);
    // Resuming a part of a paused site has to resume the site, or the switch does nothing.
    expect(withSitePaused(paused, "checkout.shop.example", false).pausedSites).toEqual([]);
  });

  it("reads the total", () => {
    expect(totalFrom(4.7)).toBe(4);
    expect(totalFrom(-1)).toBe(0);
    expect(totalFrom("9")).toBe(0);
  });
});
