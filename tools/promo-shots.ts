/**
 * The pictures Not Sent Yet's store images and promo videos are made of, taken from the real,
 * built extension in Chromium on the made-up newsletter page of `tests/demo-page.ts` (no real
 * site's name or look), with its made-up trackers answered locally: the page with the note after
 * typing, the popup listing what was held, the settings page, the welcome page, and which of the
 * page's sends reached each tracker with the extension switched off and on.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, chromium, type Page, type Worker } from "playwright";

import { DEMO_ADDRESS, demoPage, TRACKER_ADDRESSES } from "../tests/demo-page.ts";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** The email typed in the pictures. */
export const DEMO_EMAIL = "jane.doe@example.com";

/** One of the page's trackers, and whether its send arrived without and with the extension. */
export interface TrackerOutcome {
  readonly company: string;
  readonly detail: string;
  readonly arrivedWithout: boolean;
  readonly arrivedWith: boolean;
}

/** Every picture the store images and videos use. */
export interface Shots {
  readonly pageWithNote: Buffer;
  readonly popup: Buffer;
  readonly settings: Buffer;
  readonly welcome: Buffer;
  readonly outcomes: readonly TrackerOutcome[];
}

/** The page's trackers as the pictures name them, by the start of the address they send to. */
const TRACKERS_SHOWN = [
  { address: TRACKER_ADDRESSES.dataBroker, company: "LiveRamp", detail: "Your email address" },
  {
    address: TRACKER_ADDRESSES.analytics,
    company: "Google Analytics",
    detail: "Your email address",
  },
  { address: TRACKER_ADDRESSES.adPixel, company: "Meta Pixel", detail: "Your email, hashed" },
  { address: TRACKER_ADDRESSES.recorder, company: "Hotjar", detail: "A recording of your typing" },
  {
    address: TRACKER_ADDRESSES.unlisted,
    company: "An unlisted collector",
    detail: "Your password",
  },
] as const;

/** Open the page, type as a person would, and leave the email field. */
async function typeOnPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto(DEMO_ADDRESS);
  await page.locator("#email").click();
  await page.keyboard.type(DEMO_EMAIL, { delay: 20 });
  await page.waitForTimeout(300);
  await page.locator("#password").click();
  await page.keyboard.type("correct horse", { delay: 20 });
  await page.waitForTimeout(900);
  return page;
}

/** Change the settings through the service worker. */
async function setSettings(worker: Worker, settings: Record<string, unknown>): Promise<void> {
  await worker.evaluate(async (wanted) => {
    const stored = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...(stored.settings as object), ...wanted } });
  }, settings);
  await new Promise((resolve) => setTimeout(resolve, 500));
}

/** Take every picture from the built extension in `dist/`. */
export async function takeShots(): Promise<Shots> {
  const extensionFolder = join(REPOSITORY_ROOT, "dist");
  const context = await chromium.launchPersistentContext(
    mkdtempSync(join(tmpdir(), "not-sent-yet-shots-")),
    {
      channel: "chromium",
      locale: "en-US",
      deviceScaleFactor: 2,
      colorScheme: "light",
      args: [
        `--disable-extensions-except=${extensionFolder}`,
        `--load-extension=${extensionFolder}`,
      ],
    },
  );
  const arrived: string[] = [];
  try {
    await context.route("**/*", async (route) => {
      const address = route.request().url();
      if (address === DEMO_ADDRESS) {
        await route.fulfill({ contentType: "text/html", body: demoPage() });
      } else if (address.startsWith("chrome-extension:")) {
        await route.continue();
      } else {
        arrived.push(address);
        await route.fulfill({ status: 204, body: "" });
      }
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    for (const page of context.pages()) {
      if (page.url().includes("welcome")) await page.close();
    }

    // Which sends arrive with the extension off, then on.
    await setSettings(worker, { isOn: false });
    arrived.length = 0;
    await (await typeOnPage(context)).close();
    const arrivedWithout = [...arrived];
    await setSettings(worker, { isOn: true });
    arrived.length = 0;
    const page = await typeOnPage(context);
    const arrivedWith = [...arrived];
    const pageWithNote = await page.screenshot();
    const outcomes = TRACKERS_SHOWN.map((tracker) => ({
      company: tracker.company,
      detail: tracker.detail,
      arrivedWithout: arrivedWithout.some((address) => address.startsWith(tracker.address)),
      arrivedWith: arrivedWith.some((address) => address.startsWith(tracker.address)),
    }));

    // The popup, as if opened on the page's tab.
    const tabId = await worker.evaluate(async (wanted) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((tab) => tab.url === wanted)?.id ?? -1;
    }, DEMO_ADDRESS);
    const popupPage = await context.newPage();
    await popupPage.addInitScript((id) => {
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = (async (info: chrome.tabs.QueryInfo) => {
        const tabs = await query({});
        return info.active === true ? tabs.filter((tab) => tab.id === id) : query(info);
      }) as typeof chrome.tabs.query;
    }, tabId);
    await popupPage.setViewportSize({ width: 340, height: 200 });
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await popupPage.waitForTimeout(500);
    const popup = await popupPage.locator("body").screenshot();

    await worker.evaluate(
      async (details) => chrome.storage.local.set({ savedDetails: details }),
      { emails: [DEMO_EMAIL], phones: ["+15551234567"] },
    );
    const settingsPage = await context.newPage();
    await settingsPage.setViewportSize({ width: 900, height: 1400 });
    await settingsPage.goto(`chrome-extension://${extensionId}/settings.html`);
    await settingsPage.waitForTimeout(300);
    const top = await settingsPage.locator("#your-details").boundingBox();
    const bottom = await settingsPage.locator("#phone-list").boundingBox();
    const settings = await settingsPage.screenshot({
      clip: {
        x: 0,
        y: (top?.y ?? 0) + 4,
        width: 900,
        height: (bottom?.y ?? 0) + (bottom?.height ?? 0) - (top?.y ?? 0) + 80,
      },
    });
    await worker.evaluate(async () => chrome.storage.local.remove("savedDetails"));

    const welcomePage = await context.newPage();
    await welcomePage.setViewportSize({ width: 1000, height: 640 });
    await welcomePage.goto(`chrome-extension://${extensionId}/welcome.html`);
    const welcome = await welcomePage.screenshot();
    return { pageWithNote, popup, settings, welcome, outcomes };
  } finally {
    await context.close();
  }
}
