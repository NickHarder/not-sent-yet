/**
 * Chrome's own autofill, set off through its developer tools with a made-up person, on pages that
 * hide fields: to catch the filling, and as sign-in, checkout and multi-step forms do.
 */
import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { autofill, CARD } from "./autofill.ts";
import { ExtensionBrowser } from "./browser.ts";

/** The fields a person sees on most of these pages. */
const SEEN = `<p><label>Name <input id="n" autocomplete="name"></label></p>
  <p><label>Email <input id="e" autocomplete="email"></label></p>
  <p><label>ZIP <input id="z" autocomplete="postal-code"></label></p>`;

/** Keeps every value the page's own scripts ever saw in a field, by its id. */
const SPY = `<script>
  const heard = {};
  for (const type of ["input", "change", "blur", "keydown"]) {
    addEventListener(type, ({ target }) => {
      if (target.value) (heard[target.id] ??= new Set()).add(target.value);
    }, true);
  }
</script>`;

let browser: ExtensionBrowser;

beforeAll(async () => {
  browser = await ExtensionBrowser.open();
});

afterAll(async () => {
  await browser.context.close();
});

beforeEach(async () => {
  await browser.closePages();
  browser.arrived = [];
});

/** Open a page with this body. */
function open(body: string): Promise<Page> {
  return browser.openPage(
    "https://shop.example/a",
    `<!doctype html><title>A shop</title><body>${SPY}${body}</body>`,
  );
}

/** Every field's value, by its id. */
function values(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLInputElement>("input, textarea")].map((field) => [
        field.id,
        field.value,
      ]),
    ),
  );
}

/** The words of the popup opened on a page. */
async function popupText(page: Page): Promise<string> {
  const popup = await browser.openPopup(page);
  await popup.waitForTimeout(200);
  const text = await popup.locator("main").innerText();
  await popup.close();
  return text;
}

describe("fields hidden from the person", () => {
  const hidings: Record<string, string> = {
    "see-through": '<input id="h" autocomplete="tel" style="opacity:0">',
    "see-through around": '<div style="opacity:0.01"><input id="h" autocomplete="tel"></div>',
    "off the page": '<input id="h" autocomplete="tel" style="position:absolute;left:-9999px">',
    "without size":
      '<input id="h" autocomplete="tel" style="width:1px;height:1px;padding:0;border:0">',
    "cut off": '<div style="height:0;overflow:hidden"><input id="h" autocomplete="tel"></div>',
    "clipped by inset": '<div style="clip-path:inset(50%)"><input id="h" autocomplete="tel"></div>',
    "clipped to a circle": '<input id="h" autocomplete="tel" style="clip-path:circle(0)">',
    "clipped to a line":
      '<input id="h" autocomplete="tel" style="clip-path:polygon(0 0,0 0,0 100%,0 100%)">',
    "clipped the old way":
      '<input id="h" autocomplete="tel" style="position:absolute;clip:rect(0,0,0,0)">',
    covered: `<div style="position:relative"><input id="h" autocomplete="tel">
      <div style="position:absolute;inset:-5px;background:#fff"></div></div>`,
    "far off to the side":
      '<input id="h" autocomplete="tel" style="position:absolute;left:9999px">',
    "beyond a page that doesn't scroll": `<style>html, body { overflow: hidden }</style>
      <input id="h" autocomplete="tel" style="position:absolute;top:9999px">`,
    "behind the page": `<div style="background:#fff;padding:9px">
      <input id="h" autocomplete="tel" style="position:relative;z-index:-1"></div>`,
    "faded by a filter": '<input id="h" autocomplete="tel" style="filter:opacity(0)">',
  };

  for (const [name, html] of Object.entries(hidings)) {
    it(`empties one that is ${name}, before the page hears of it`, async () => {
      const page = await open(`<form>${SEEN}${html}</form>`);
      await autofill(page, "#n");
      expect(await values(page)).toEqual({
        n: "Jane Doe",
        e: "jane.doe@example.com",
        z: "62701",
        h: "",
      });
      expect(await page.evaluate("heard.h?.size ?? 0")).toBe(0);
    });
  }

  it("empties hidden card fields", async () => {
    const page = await open(`<form>
      <p><label>Card number <input id="number" autocomplete="cc-number"></label></p>
      <p><label>Month <input id="month" autocomplete="cc-exp-month"></label></p>
      <p><label>Year <input id="year" autocomplete="cc-exp-year"></label></p>
      <input id="holder" autocomplete="cc-name" style="opacity:0"></form>`);
    await autofill(page, "#number", true);
    expect(await values(page)).toMatchObject({ number: CARD.number, month: "12", holder: "" });
  });

  it("keeps the values from a page that listens for Chrome's coming autofill event", async () => {
    // Not in Chrome for everyone yet: it hands the page every value before the fields are filled.
    const newer = await ExtensionBrowser.open(["--enable-blink-features=AutofillEvent"]);
    try {
      const hear = `<script>const told = [];
        addEventListener("autofill", ({ autofillValues }) => {
          told.push(...autofillValues.map(({ field }) => field.id));
        }, true);</script>`;
      const openThere = (path: string, body: string) =>
        newer.openPage(
          `https://shop.example/${path}`,
          `<!doctype html><body>${hear}${body}</body>`,
        );
      const honest = await openThere("a", `<form>${SEEN}</form>`);
      await autofill(honest, "#n");
      expect(await honest.evaluate("told")).toEqual(["n", "e", "z"]);
      const hiding = await openThere(
        "b",
        `<form>${SEEN}<input id="h" autocomplete="tel" style="opacity:0"></form>`,
      );
      await autofill(hiding, "#n");
      expect(await hiding.evaluate("told")).toEqual([]);
      expect((await values(hiding)).h).toBe("");
    } finally {
      await newer.context.close();
    }
  });

  it("says what it emptied, and puts it back from the popup", async () => {
    const page = await open(
      `<form>${SEEN}<input id="h" autocomplete="tel" style="opacity:0"></form>`,
    );
    await autofill(page, "#n");
    expect(await page.locator("not-sent-yet-note").count()).toBe(1);
    expect(await popupText(page)).toContain("Hidden fields emptied: phone number.");
    const stored = await browser.worker.evaluate(async () =>
      JSON.stringify([await chrome.storage.session.get(), await chrome.storage.local.get()]),
    );
    expect(stored).not.toContain("2025550143");
    const popup = await browser.openPopup(page);
    await popup.getByRole("button", { name: "Put back" }).click();
    await popup.waitForTimeout(300);
    expect(await popup.locator("#hidden-fields").isHidden()).toBe(true);
    await popup.close();
    expect((await values(page)).h).toContain("2025550143");
    // This page's fields are left alone from then on.
    await page.evaluate("document.forms[0].reset()");
    await autofill(page, "#n");
    expect((await values(page)).h).toContain("2025550143");
  });

  it("does nothing when switched off, and fills in again when the site is paused", async () => {
    const form = `<form>${SEEN}<input id="h" autocomplete="tel" style="opacity:0"></form>`;
    const page = await open(form);
    await autofill(page, "#n");
    expect((await values(page)).h).toBe("");
    await browser.setSettings({ pausedSites: ["shop.example"] });
    expect((await values(page)).h).toContain("2025550143");
    await browser.setSettings({ pausedSites: [], emptiesHiddenFields: false });
    const other = await open(form);
    await autofill(other, "#n");
    expect((await values(other)).h).toContain("2025550143");
    await browser.setSettings({ emptiesHiddenFields: true });
  });
});

describe("forms that hide fields for a reason", () => {
  it("fills in a next step as soon as the page shows it", async () => {
    const page = await open(`<form><div style="width:320px;overflow:hidden">
      <div id="steps" style="display:flex;width:640px;transition:transform .2s">
        <div style="width:320px">${SEEN}<button type="button"
          onclick="steps.style.transform='translateX(-320px)'">Next</button></div>
        <div style="width:320px"><label>Phone <input id="h" autocomplete="tel"></label></div>
      </div></div></form>`);
    await autofill(page, "#n");
    expect((await values(page)).h).toBe("");
    await page.getByRole("button", { name: "Next" }).click();
    await page.waitForTimeout(1200);
    expect((await values(page)).h).toContain("2025550143");
    expect(await page.evaluate("[...heard.h].length")).toBeGreaterThan(0);
    expect(await popupText(page)).not.toContain("Hidden fields");
  });

  it("offers to put a field back that the form can't be sent without", async () => {
    const page = await open(
      `<form>${SEEN}<input id="h" autocomplete="tel" required style="opacity:0"><button>Send</button></form>`,
    );
    await autofill(page, "#n");
    await page.evaluate(() => document.querySelector("not-sent-yet-note")?.remove());
    await page.getByRole("button", { name: "Send" }).click();
    await page.waitForTimeout(300);
    expect(await page.locator("not-sent-yet-note").count()).toBe(1);
    // The note is in a closed root: press its button where it is.
    await page.keyboard.press("Tab");
    const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.mouse.click(width - 16 - 10 - 28 - 10 - 30, height - 16 - 30);
    await page.waitForTimeout(300);
    expect((await values(page)).h).toContain("2025550143");
  });

  it("leaves a sign-in's hidden email address alone, and nothing else beside a password", async () => {
    const page = await open(`<form>
      <p><label>Name <input id="n" autocomplete="name"></label></p>
      <p><label>ZIP <input id="z" autocomplete="postal-code"></label></p>
      <p><label>Password <input id="p" type="password"></label></p>
      <div style="opacity:0"><input id="e" autocomplete="email"><input id="h" autocomplete="tel"></div>
      </form>`);
    await autofill(page, "#n");
    expect(await values(page)).toMatchObject({ e: "jane.doe@example.com", h: "" });
  });

  it("leaves what a page fills in itself alone", async () => {
    const page = await open(
      '<form><input id="v"><input id="h" autocomplete="tel" style="opacity:0"></form>',
    );
    await page.evaluate(() => {
      const field = document.getElementById("h") as HTMLInputElement;
      field.value = "2025550143";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForTimeout(700);
    expect((await values(page)).h).toBe("2025550143");
  });

  it("fills in fields that open up as the address is filled in", async () => {
    const page = await open(`<form>${SEEN}
      <div id="more" style="height:0;overflow:hidden;transition:height .3s">
        <input id="h" autocomplete="tel"></div></form>
      <script>z.addEventListener("input", () => { more.style.height = "60px"; });</script>`);
    await autofill(page, "#n");
    await page.waitForTimeout(1000);
    expect((await values(page)).h).toContain("2025550143");
  });

  it("leaves fields alone on a page that reads from right to left or scrolls from its end", async () => {
    const page = await open(`<script>document.documentElement.dir = "rtl"</script><form>${SEEN}
      <div style="width:2500px"><div style="width:200px;margin-right:2000px">
        <input id="h" autocomplete="tel"></div></div>
      <div style="height:80px;overflow:auto;display:flex;flex-direction:column-reverse">
        <div style="height:300px;flex:none"><input id="up" autocomplete="organization"></div></div>
      </form>`);
    await autofill(page, "#n");
    const filled = await values(page);
    expect(filled.h).toContain("2025550143");
    expect(filled.up).toBe("Acme");
  });

  it("leaves fields alone in a wrapper without a box of its own", async () => {
    const page = await open(`<form>${SEEN}<div style="display:contents;overflow:hidden">
      <input id="h" autocomplete="tel"></div></form>`);
    await autofill(page, "#n");
    expect((await values(page)).h).toContain("2025550143");
  });

  it("leaves every field alone that can be seen or scrolled to", async () => {
    const page =
      await open(`<div style="position:fixed;top:0;left:0;right:0;height:40px;background:#fff"></div>
      <form style="margin-top:60px">${SEEN}
      <div style="height:60px;overflow:auto"><div style="height:200px"></div>
        <input id="scrolled" autocomplete="organization"></div>
      <div style="position:relative;height:40px;border:1px solid"><label for="faint"
        style="position:absolute;top:0;left:0;background:#fff">Street</label>
        <textarea id="faint" autocomplete="street-address" style="background:none"></textarea></div>
      <div style="height:2000px"></div>
      <label>Phone <input id="below" autocomplete="tel"></label></form>`);
    await autofill(page, "#n");
    const filled = await values(page);
    expect(filled.scrolled).toBe("Acme");
    expect(filled.faint).toBe("1 Main St");
    expect(filled.below).toContain("2025550143");
    expect(await page.locator("not-sent-yet-note").count()).toBe(0);
  });
});
