/** The words the extension shows, and the popup worked out from a tab's state. */
import { describe, expect, it } from "vitest";
import { recorderRules } from "../src/core/network-rules.ts";
import {
  BACKGROUND_SENDS,
  entryDetailWords,
  pageNoteWords,
  tabWords,
  totalWords,
} from "../src/core/wording.ts";
import { countOf, heldEntries, popupView } from "../src/popup-view.ts";

const NOON = Date.UTC(2026, 11, 19, 12, 0);

describe("wording", () => {
  it("names held details plainly", () => {
    expect(entryDetailWords({ kind: "email", how: "hashed", company: "Meta" })).toBe(
      "Email address, hashed",
    );
    expect(entryDetailWords({ kind: "phone", how: "as typed", company: "Meta" })).toBe(
      "Phone number",
    );
    expect(entryDetailWords({ kind: "typing", how: "as typed", company: "Hotjar" })).toBe(
      "Typing, recorder paused",
    );
    expect(entryDetailWords({ kind: "typing", how: "as typed", company: BACKGROUND_SENDS })).toBe(
      "Background sends, paused",
    );
    expect(pageNoteWords("email", "LiveRamp")).toBe(
      "Not sent yet: your email address was kept from LiveRamp.",
    );
    expect(pageNoteWords("typing", "Hotjar")).toBe(
      "Not sent yet: Hotjar won't get your typing until you submit.",
    );
  });

  it("counts in words", () => {
    expect(tabWords("holding", "shop.example", 0).headline).toBe(
      "Nothing held on shop.example yet",
    );
    expect(tabWords("holding", "shop.example", 1).headline).toBe("Held on shop.example: 1 send");
    expect(totalWords(1234)).toBe("1,234 sends held since you added it.");
    expect(totalWords(0)).toBe("Nothing held yet.");
  });

  it("uses no exclamation marks or banned words", () => {
    const sentences = [
      pageNoteWords("email", "X"),
      tabWords("holding", "a.b", 3).headline,
      totalWords(2),
    ].join(" ");
    expect(sentences).not.toMatch(/!|powerful|seamless|simply|\bAI\b/);
  });
});

describe("popup", () => {
  const held = [
    {
      kind: "email" as const,
      how: "as typed" as const,
      company: "LiveRamp",
      site: "rlcdn.com",
      at: NOON,
      count: 2,
    },
  ];
  const status = { startedAt: NOON - 60_000, needsReload: false };
  const recorderRuleId = recorderRules(5, 1)[0]?.id ?? 0;
  const page = {
    address: "https://www.shop.example/signup",
    held,
    matched: [],
    hidden: [],
    status,
    isOn: true,
    isPaused: false,
    total: 12,
    locale: "en-US",
  };

  it("merges the guard's holds with matched network rules, newest first, ignoring older pages", () => {
    const entries = heldEntries(
      held,
      [
        { ruleId: recorderRuleId, timeStamp: NOON + 1000 },
        { ruleId: recorderRuleId, timeStamp: NOON - 120_000 },
      ],
      status.startedAt,
    );
    expect(entries.map((entry) => entry.company)).toEqual(["Hotjar", "LiveRamp"]);
    expect(countOf(entries)).toBe(3);
    expect(heldEntries(held, [], NOON + 1)).toEqual([]);
  });

  it("draws a web page's tab", () => {
    const view = popupView(page);
    expect(view.site).toBe("shop.example");
    expect(view.headline).toBe("Held on shop.example: 2 sends");
    expect(view.lines).toEqual([
      { detail: "Email address", who: "LiveRamp, 2 times", site: "rlcdn.com" },
    ]);
    expect(view.totalLine).toBe("12 sends held since you added it.");
    expect(view.needsReload).toBe(false);
  });

  it("never claims to hold where it doesn't", () => {
    expect(popupView({ ...page, address: "chrome://extensions" }).headline).toBe(
      "Not Sent Yet works on web pages.",
    );
    expect(popupView({ ...page, isPaused: true })).toMatchObject({
      headline: "Paused on shop.example",
      lines: [],
    });
    expect(popupView({ ...page, isOn: false }).headline).toBe("Not Sent Yet is off.");
    expect(popupView({ ...page, status: null }).needsReload).toBe(true);
    expect(
      popupView({ ...page, status: null, address: "https://chromewebstore.google.com/x" }),
    ).toMatchObject({ needsReload: false, site: null });
  });
});
