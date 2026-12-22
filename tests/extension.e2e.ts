/**
 * Not Sent Yet end to end: the built extension in Chromium, on a made-up sign-up page served in
 * place of a real site, with made-up trackers served in place of real ones and every request to
 * them recorded. Typing holds the sends that carry what was typed, in both layers; Subscribe
 * releases them; the page's own site always gets its request; pausing the site lets everything go.
 */
import { createHash } from "node:crypto";

import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ExtensionBrowser } from "./browser.ts";
import {
  ACCOUNT_ADDRESS,
  ACCOUNT_SENDS,
  accountPage,
  DEMO_ADDRESS,
  demoPage,
  TRACKER_ADDRESSES,
} from "./demo-page.ts";

/** The email typed in every test. */
const EMAIL = "jane.doe@example.com";

/** The email saved under "Your details", and its SHA-256 as ad platforms send it. */
const SAVED_EMAIL = "sam.lee@example.com";
const SAVED_EMAIL_SHA256 = createHash("sha256").update(SAVED_EMAIL).digest("hex");

let browser: ExtensionBrowser;

beforeAll(async () => {
  browser = await ExtensionBrowser.open();
  browser.pages.set(ACCOUNT_ADDRESS, accountPage(SAVED_EMAIL, SAVED_EMAIL_SHA256));
});

afterAll(async () => {
  await browser.context.close();
});

beforeEach(async () => {
  await browser.closePages();
  browser.arrived = [];
});

/** Requests that reached an address starting with this. */
function arrivedAt(addressStart: string) {
  return browser.arrivedAt(addressStart);
}

/** Open the sign-up page and type the email and a password, as a person would. */
async function openAndType(): Promise<Page> {
  const page = await browser.openPage(DEMO_ADDRESS, demoPage());
  await page.locator("#email").click();
  await page.keyboard.type(EMAIL, { delay: 15 });
  await page.waitForTimeout(300);
  await page.locator("#password").click();
  await page.keyboard.type("correct horse", { delay: 15 });
  await page.waitForTimeout(1200);
  return page;
}

describe("Not Sent Yet, end to end", () => {
  it("holds every send that carries the typing, and lets the page's own site have it", async () => {
    const page = await openAndType();
    expect(arrivedAt(TRACKER_ADDRESSES.dataBroker)).toEqual([]);
    expect(arrivedAt(TRACKER_ADDRESSES.analytics)).toEqual([]);
    expect(arrivedAt(TRACKER_ADDRESSES.adPixel)).toEqual([]);
    expect(arrivedAt(TRACKER_ADDRESSES.unlisted)).toEqual([]);
    expect(arrivedAt(TRACKER_ADDRESSES.recorder)).toEqual([]);
    expect(arrivedAt(TRACKER_ADDRESSES.ownSite).length).toBeGreaterThan(0);
    expect(await page.locator("not-sent-yet-note").count()).toBe(1);

    const tabId = await browser.tabIdOf(page);
    const state = await browser.worker.evaluate(async (id) => {
      const stored = await chrome.storage.session.get(`tab:${id}`);
      return stored[`tab:${id}`] as { held: { kind: string; company: string }[] };
    }, tabId);
    const companies = new Set(state.held.map((entry) => entry.company));
    expect(companies).toContain("LiveRamp");
    expect(companies).toContain("Google");
    expect(companies).toContain("unlisted-example.net");
    expect(JSON.stringify(state)).not.toContain(EMAIL);
    expect(JSON.stringify(state)).not.toContain("correct horse");
    await page.close();
  });

  it("lets the sends go once the form is submitted", async () => {
    const page = await openAndType();
    expect(arrivedAt(TRACKER_ADDRESSES.dataBroker)).toEqual([]);
    await page.getByRole("button", { name: "Subscribe" }).click();
    await expect
      .poll(() => arrivedAt(`${TRACKER_ADDRESSES.dataBroker}?after=submit`).length)
      .toBe(1);
    expect(arrivedAt(TRACKER_ADDRESSES.dataBroker)[0]?.body).toContain(EMAIL);
    // The recorder's uploads resume after Submit.
    await page.evaluate((address) => {
      const request = new XMLHttpRequest();
      request.open("POST", address);
      request.send("later");
    }, TRACKER_ADDRESSES.recorder);
    await expect.poll(() => arrivedAt(TRACKER_ADDRESSES.recorder).length).toBe(1);
    await page.close();
  });

  it("holds nothing on a paused site", async () => {
    await browser.setSettings({ pausedSites: ["shop.example"] });
    const page = await openAndType();
    expect(arrivedAt(TRACKER_ADDRESSES.dataBroker).length).toBeGreaterThan(0);
    expect(arrivedAt(TRACKER_ADDRESSES.adPixel).length).toBeGreaterThan(0);
    await page.close();
    await browser.setSettings({ pausedSites: [] });
  });

  it("holds an email from an unlisted site only in stricter mode", async () => {
    /** Have the page send the email to an unlisted site, and say whether it arrived. */
    const sendToUnlisted = async (page: Page): Promise<boolean> => {
      const before = arrivedAt(TRACKER_ADDRESSES.unlisted).length;
      await page.evaluate(
        ([address, email]) =>
          fetch(`${address}?e=${encodeURIComponent(email)}`).catch(() => undefined),
        [TRACKER_ADDRESSES.unlisted, EMAIL] as const,
      );
      await page.waitForTimeout(300);
      return arrivedAt(TRACKER_ADDRESSES.unlisted).length > before;
    };
    const ordinary = await openAndType();
    expect(await sendToUnlisted(ordinary)).toBe(true);
    await ordinary.close();
    await browser.setSettings({ isStrict: true });
    const strict = await openAndType();
    expect(await sendToUnlisted(strict)).toBe(false);
    await strict.close();
    await browser.setSettings({ isStrict: false });
  });

  it("holds nothing when switched off", async () => {
    await browser.setSettings({ isOn: false });
    const page = await openAndType();
    expect(arrivedAt(TRACKER_ADDRESSES.dataBroker).length).toBeGreaterThan(0);
    expect(await page.locator("not-sent-yet-note").count()).toBe(0);
    await page.close();
    await browser.setSettings({ isOn: true });
  });

  it("shows what it held in the popup, in words", async () => {
    const page = await openAndType();
    const popup = await browser.openPopup(page);
    await expect
      .poll(() => popup.locator("#headline").textContent())
      .toMatch(/^Held on shop\.example: \d+ sends$/);
    const list = (await popup.locator("#held-list").textContent()) ?? "";
    expect(list).toContain("Email address");
    expect(list).toContain("LiveRamp");
    expect(await popup.locator("#site-label").textContent()).toBe("Hold on shop.example");
    await popup.close();
    await page.close();
  });
});

describe("Not Sent Yet's saved details, end to end", () => {
  it("holds a saved email from trackers on a page where nothing is typed, and nowhere else", async () => {
    const settingsPage = await browser.context.newPage();
    await settingsPage.goto(browser.extensionAddress("settings.html"));
    await settingsPage.locator("#email-input").fill("not an email");
    await settingsPage.locator("#email-form button").click();
    await expect
      .poll(() => settingsPage.locator("#details-said").textContent())
      .toBe("That doesn’t look like an email address.");
    await settingsPage.locator("#email-input").fill(` ${SAVED_EMAIL.toUpperCase()} `);
    await settingsPage.locator("#email-form button").click();
    await expect
      .poll(() => settingsPage.locator("#email-list li span").textContent())
      .toBe("s•••@example.com");
    await settingsPage.waitForTimeout(500);

    const page = await browser.context.newPage();
    await page.goto(ACCOUNT_ADDRESS);
    await page.waitForTimeout(800);
    expect(arrivedAt(ACCOUNT_SENDS.adPixel)).toEqual([]);
    expect(arrivedAt(ACCOUNT_SENDS.signIn)).toHaveLength(1);
    expect(arrivedAt(ACCOUNT_SENDS.ownSite)).toHaveLength(1);
    expect(arrivedAt(ACCOUNT_SENDS.unlisted)).toHaveLength(1);

    const kept = await browser.worker.evaluate(async () =>
      JSON.stringify(await chrome.storage.local.get()),
    );
    expect(kept).not.toContain(SAVED_EMAIL_SHA256);
    expect(kept.match(/sam\.lee@example\.com/g)).toHaveLength(1);

    await settingsPage.getByRole("button", { name: /Remove the email address/ }).click();
    await settingsPage.waitForTimeout(500);
    browser.arrived = [];
    await page.reload();
    await page.waitForTimeout(800);
    expect(arrivedAt(ACCOUNT_SENDS.adPixel)).toHaveLength(1);
    await page.close();
    await settingsPage.close();
  });
});
