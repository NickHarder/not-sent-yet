/** The network rules made for a typed value and for session recorders. */
import { describe, expect, it } from "vitest";

import { recorderRules, valueRules } from "../src/core/network-rules.ts";

describe("valueRules", () => {
  it("makes one rule per address form, for the tab, for listed trackers only", () => {
    const made = valueRules(100, 7, "jane@example.com", "email", false);
    expect(made.length).toBeGreaterThan(4);
    expect(made.map((item) => item.rule.id)).toEqual(made.map((_, index) => 100 + index));
    for (const { rule, meaning } of made) {
      expect(rule.condition.tabIds).toEqual([7]);
      expect(rule.condition.domainType).toBe("thirdParty");
      expect(rule.condition.requestDomains).toContain("rlcdn.com");
      expect(rule.condition.resourceTypes).not.toContain("main_frame");
      expect(meaning.company).toBe("A tracker");
    }
    expect(made.map((item) => item.rule.condition.urlFilter)).toContain("jane%40example.com");
  });

  it("covers every other site in stricter mode and for passwords", () => {
    for (const made of [
      valueRules(1, 1, "jane@example.com", "email", true),
      valueRules(1, 1, "hunter22", "password", false),
    ]) {
      expect(made[0]?.rule.condition.requestDomains).toBeUndefined();
      expect(made[0]?.meaning.company).toBe("Another site");
    }
  });

  it("makes nothing for a value too short to hold", () => {
    expect(valueRules(1, 1, "ab", "email", false)).toEqual([]);
  });
});

describe("recorderRules", () => {
  it("pauses each recorder's uploads, not its script", () => {
    const made = recorderRules(500, 3);
    const hotjar = made.find((item) => item.meaning.company === "Hotjar");
    expect(hotjar?.rule.condition.requestDomains).toContain("hotjar.com");
    expect(hotjar?.rule.condition.resourceTypes).not.toContain("script");
    expect(hotjar?.meaning.kind).toBe("typing");
  });
});
