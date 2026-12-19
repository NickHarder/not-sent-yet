import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HOLD_PRIORITY, NOTE_PRIORITY, savedDetailRules } from "../src/core/network-rules.ts";
import {
  maskedEmail,
  maskedPhone,
  NO_SAVED_DETAILS,
  normalisedEmail,
  normalisedPhone,
  savedAddressForms,
  savedDetailsFrom,
  withDetailAdded,
  withDetailRemoved,
} from "../src/core/saved-details.ts";
import { DEFAULT_SETTINGS } from "../src/core/settings.ts";
import { SIGN_IN_AND_PAYMENT_DOMAINS } from "../src/core/trackers.ts";
import { notedWords } from "../src/core/wording.ts";
import { notedLineOf } from "../src/popup-view.ts";

/** A hash from Node's own crypto, as the oracle. */
function hex(algorithm: string, text: string): string {
  return createHash(algorithm).update(text).digest("hex");
}

describe("saved details", () => {
  it("normalises email addresses and phone numbers, and refuses what isn't one", () => {
    expect(normalisedEmail("  Jane.Doe@Example.com ")).toBe("jane.doe@example.com");
    expect(normalisedEmail("jane@")).toBeNull();
    expect(normalisedPhone("+1 (555) 123-4567")).toBe("+15551234567");
    expect(normalisedPhone("555 123 4567")).toBe("5551234567");
    expect(normalisedPhone("12345")).toBeNull();
    expect(normalisedPhone("call me")).toBeNull();
  });

  it("adds within limits and says why it didn't", () => {
    let details = NO_SAVED_DETAILS;
    for (const name of ["a", "b", "c", "d", "e"]) {
      details = withDetailAdded(details, "email", `${name}@example.com`).details;
    }
    expect(details.emails).toHaveLength(5);
    expect(withDetailAdded(details, "email", "f@example.com").problem).toBe(
      "You can save up to 5 email addresses.",
    );
    expect(withDetailAdded(details, "email", "A@example.com").problem).toBe(
      "That one is already saved.",
    );
    expect(withDetailAdded(details, "phone", "abc").problem).toBe(
      "That doesn’t look like a phone number.",
    );
    expect(withDetailRemoved(details, "email", "a@example.com").emails).not.toContain(
      "a@example.com",
    );
  });

  it("reads stored details defensively", () => {
    expect(savedDetailsFrom(null)).toEqual(NO_SAVED_DETAILS);
    expect(savedDetailsFrom({ emails: ["X@Y.com", "x@y.com", 4, "nope"], phones: "555" })).toEqual({
      emails: ["x@y.com"],
      phones: [],
    });
  });

  it("masks what it shows", () => {
    expect(maskedEmail("jane.doe@example.com")).toBe("j•••@example.com");
    expect(maskedPhone("+15551234567")).toBe("•••4567");
  });

  it("finds the platform hashes, including Google's dotless Gmail", () => {
    const forms = savedAddressForms("jane.doe@gmail.com", "email").map((form) => form.text);
    expect(forms).toContain(hex("sha256", "jane.doe@gmail.com"));
    expect(forms).toContain(hex("md5", "jane.doe@gmail.com"));
    expect(forms).toContain(hex("sha256", "janedoe@gmail.com"));
    expect(forms).toContain("jane.doe%40gmail.com");
    const phone = savedAddressForms("5551234567", "phone").map((form) => form.text);
    expect(phone).toContain(hex("sha256", "15551234567"));
    expect(phone).toContain(hex("sha256", "+15551234567"));
  });
});

describe("saved detail rules", () => {
  const details = { emails: ["jane@example.com"], phones: [] };

  it("hold from trackers and note other sites, never sign-in or payment services", () => {
    const made = savedDetailRules(1, details, DEFAULT_SETTINGS);
    const holds = made.filter((item) => item.rule.action.type === "block");
    const notes = made.filter((item) => item.rule.action.type === "allow");
    expect(holds.length).toBe(notes.length);
    expect(holds.length).toBeGreaterThan(5);
    for (const { rule } of holds) {
      expect(rule.priority).toBe(HOLD_PRIORITY);
      expect(rule.condition.requestDomains).toContain("facebook.com");
      expect(rule.condition.excludedRequestDomains).toContain("accounts.google.com");
      expect(rule.condition.domainType).toBe("thirdParty");
      expect(rule.condition.tabIds).toBeUndefined();
    }
    for (const { rule, meaning } of notes) {
      expect(rule.priority).toBe(NOTE_PRIORITY);
      expect(rule.condition.requestDomains).toBeUndefined();
      expect(rule.condition.excludedRequestDomains).toEqual(
        expect.arrayContaining(["facebook.com", ...SIGN_IN_AND_PAYMENT_DOMAINS]),
      );
      expect(meaning.isNoted).toBe(true);
    }
    expect(new Set(made.map((item) => item.rule.id)).size).toBe(made.length);
    expect(made.map((item) => item.rule.condition.urlFilter)).toContain(
      hex("sha256", "jane@example.com"),
    );
  });

  it("hold from every other site in stricter mode, leave out paused sites, and stop when off", () => {
    const strict = savedDetailRules(1, details, {
      ...DEFAULT_SETTINGS,
      isStrict: true,
      pausedSites: ["oldforum.example"],
    });
    expect(strict.every((item) => item.rule.action.type === "block")).toBe(true);
    expect(strict[0]?.rule.condition.requestDomains).toBeUndefined();
    expect(strict[0]?.rule.condition.excludedInitiatorDomains).toEqual(["oldforum.example"]);
    expect(savedDetailRules(1, details, { ...DEFAULT_SETTINGS, isOn: false })).toEqual([]);
    expect(savedDetailRules(1, NO_SAVED_DETAILS, DEFAULT_SETTINGS)).toEqual([]);
  });
});

describe("noted sends in the popup", () => {
  it("says what went through to a site that isn't a known tracker", () => {
    expect(notedWords(["email"], 1)).toBe(
      "Not held: your saved email address went to a site that isn’t a known tracker. To hold it there too, turn on Hold from every other site.",
    );
    expect(notedWords(["email", "phone", "email"], 3)).toContain(
      "email address and phone number went to a site that isn’t a known tracker, 3 times.",
    );
    expect(notedWords([], 0)).toBe("");
  });

  it("counts only this page's noted matches from the saved rules", () => {
    const state = { held: [], meanings: {}, startedAt: 1000 };
    const saved = {
      "1": { kind: "email" as const, how: "hashed" as const, company: "A tracker" },
      "2": {
        kind: "email" as const,
        how: "hashed" as const,
        company: "Another site",
        isNoted: true,
      },
    };
    const line = notedLineOf(
      state,
      [
        { ruleId: 2, rulesetId: "_dynamic", timeStamp: 2000 },
        { ruleId: 2, rulesetId: "_dynamic", timeStamp: 500 },
        { ruleId: 1, rulesetId: "_dynamic", timeStamp: 2000 },
        { ruleId: 2, rulesetId: "_session", timeStamp: 2000 },
      ],
      saved,
    );
    expect(line).toContain("your saved email address went to a site");
    expect(line).not.toContain("times");
  });
});
