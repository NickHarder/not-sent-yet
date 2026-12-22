/** The network rules made for a typed value and for session recorders. */
import { describe, expect, it } from "vitest";

import { meaningOfRule, recorderRules, valueRules } from "../src/core/network-rules.ts";

describe("valueRules", () => {
  it("holds a value in the tab, from listed trackers and Google's ad paths only", () => {
    const made = valueRules(100, 7, "jane@example.com", "email", false);
    expect(made.length).toBeGreaterThan(4);
    expect(new Set(made.map((rule) => rule.id)).size).toBe(made.length);
    for (const rule of made) {
      expect(rule.condition.tabIds).toEqual([7]);
      expect(rule.condition.domainType).toBe("thirdParty");
      expect(rule.condition.resourceTypes).not.toContain("main_frame");
      expect(meaningOfRule(rule.id)).toMatchObject({ kind: "email", company: "A tracker" });
      if (!rule.condition.urlFilter?.startsWith(".google.*/")) {
        expect(rule.condition.requestDomains).toContain("rlcdn.com");
      }
    }
    expect(made.map((rule) => rule.condition.urlFilter)).toContain("jane%40example.com");
  });

  it("covers every other site in stricter mode and for passwords", () => {
    for (const made of [
      valueRules(1, 1, "jane@example.com", "email", true),
      valueRules(1, 1, "hunter22", "password", false),
    ]) {
      expect(made[0]?.condition.requestDomains).toBeUndefined();
      expect(meaningOfRule(made[0]?.id ?? 0)?.company).toBe("Another site");
    }
  });

  it("holds a short password only as a whole parameter", () => {
    const filters = valueRules(1, 1, "pass", "password", false).map(
      (rule) => rule.condition.urlFilter,
    );
    expect(filters).toContain("=pass^");
    expect(filters).not.toContain("pass");
  });

  it("makes nothing for a value too short to hold", () => {
    expect(valueRules(1, 1, "ab", "email", false)).toEqual([]);
  });

  it("keeps ids unique across fields, and within Chrome's limit when serials run on", () => {
    const first = valueRules(0, 1, "jane@example.com", "email", false);
    const second = valueRules(first.length, 1, "Jane", "name", false);
    const ids = [...first, ...second].map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    const [late] = valueRules(2 ** 40, 1, "Jane", "name", false);
    expect(late?.id).toBeLessThan(2 ** 31);
    expect(meaningOfRule(late?.id ?? 0)?.kind).toBe("name");
  });
});

describe("recorderRules", () => {
  it("pauses each recorder's uploads, not its script", () => {
    const hotjar = recorderRules(500, 3).find(
      (rule) => meaningOfRule(rule.id)?.company === "Hotjar",
    );
    expect(hotjar?.condition.requestDomains).toContain("hotjar.com");
    expect(hotjar?.condition.resourceTypes).not.toContain("script");
    expect(meaningOfRule(hotjar?.id ?? 0)?.kind).toBe("typing");
  });
});
