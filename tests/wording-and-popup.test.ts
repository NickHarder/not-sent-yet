/** The words the extension shows, and the popup worked out from a tab's state. */
import { describe, expect, it } from "vitest";

import { entryDetailWords, pageNoteWords, tabHeadline, totalWords } from "../src/core/wording.ts";
import { heldEntries, popupView } from "../src/popup-view.ts";

const NOON = Date.UTC(2026, 11, 19, 12, 0);

describe("wording", () => {
  it("names held details plainly", () => {
    expect(entryDetailWords({ kind: "email", how: "hashed" })).toBe("Email address, hashed");
    expect(entryDetailWords({ kind: "phone", how: "as typed" })).toBe("Phone number");
    expect(entryDetailWords({ kind: "typing", how: "as typed" })).toBe("Typing, recorder paused");
    expect(pageNoteWords("email", "LiveRamp")).toBe(
      "Not sent yet: your email address was kept from LiveRamp.",
    );
    expect(pageNoteWords("typing", "Hotjar")).toBe(
      "Not sent yet: Hotjar won't get your typing until you submit.",
    );
  });

  it("counts in words", () => {
    expect(tabHeadline("shop.example", 0)).toBe(
      "Nothing typed on shop.example has gone to a tracker.",
    );
    expect(tabHeadline("shop.example", 1)).toBe("Held on shop.example: 1 send");
    expect(totalWords(1234)).toBe("1,234 sends held since you added it.");
    expect(totalWords(0)).toBe("Nothing held yet.");
  });

  it("uses no exclamation marks or banned words", () => {
    const sentences = [pageNoteWords("email", "X"), tabHeadline("a.b", 3), totalWords(2)].join(" ");
    expect(sentences).not.toMatch(/!|powerful|seamless|simply|\bAI\b/);
  });
});

describe("popup", () => {
  const state = {
    held: [
      {
        kind: "email" as const,
        how: "as typed" as const,
        company: "LiveRamp",
        site: "rlcdn.com",
        at: NOON,
      },
    ],
    meanings: { "9": { kind: "typing" as const, how: "as typed" as const, company: "Hotjar" } },
    startedAt: NOON - 60_000,
  };

  it("merges the guard's holds with matched network rules, newest first, ignoring older pages", () => {
    const entries = heldEntries(state, [
      { ruleId: 9, rulesetId: "_session", timeStamp: NOON + 1000 },
      { ruleId: 9, rulesetId: "_session", timeStamp: NOON - 120_000 },
      { ruleId: 77, rulesetId: "_session", timeStamp: NOON + 2000 },
    ]);
    expect(entries.map((entry) => entry.company)).toEqual(["Hotjar", "LiveRamp"]);
  });

  it("draws a web page's tab", () => {
    const view = popupView({
      address: "https://www.shop.example/signup",
      state,
      matched: [],
      isOn: true,
      isPaused: false,
      total: 12,
      locale: "en-US",
    });
    expect(view.site).toBe("shop.example");
    expect(view.headline).toBe("Held on shop.example: 1 send");
    expect(view.lines[0]?.detail).toBe("Email address");
    expect(view.lines[0]?.who).toMatch(/^LiveRamp, /);
    expect(view.totalLine).toBe("12 sends held since you added it.");
  });

  it("says so on a page it doesn't work on, and when paused", () => {
    expect(
      popupView({
        address: "chrome://extensions",
        state: null,
        matched: [],
        isOn: true,
        isPaused: false,
        total: 0,
      }).headline,
    ).toBe("Not Sent Yet works on web pages.");
    expect(
      popupView({
        address: "https://a.example/",
        state: null,
        matched: [],
        isOn: true,
        isPaused: true,
        total: 0,
      }).subline,
    ).toBe("Paused on this site.");
  });
});
