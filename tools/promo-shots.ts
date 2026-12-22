/**
 * The pictures Not Sent Yet's store images and promo videos are made of, taken from the real,
 * built extension in Chromium on the made-up newsletter page of `tests/demo-page.ts` (no real
 * site's name or look), with its made-up trackers answered locally: the page with the note after
 * typing, the popup listing what was held, a page whose hidden fields Chrome filled in, and which of the
 * page's sends reached each tracker with the extension switched off and on.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, chromium, type Page, type Worker } from "playwright";

import { autofill } from "../tests/autofill.ts";
import {
  DEMO_ADDRESS,
  demoPage,
  HIDING_ADDRESS,
  hidingPage,
  TRACKER_ADDRESSES,
} from "../tests/demo-page.ts";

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
  /** That page's note by itself, four device pixels to a CSS pixel, to be shown large. */
  readonly note: Buffer;
  readonly popup: Buffer;
  /** A page whose hidden fields Chrome filled in, with the note that says they were emptied. */
  readonly pageWithHiddenNote: Buffer;
  /** That note by itself. */
  readonly hiddenNote: Buffer;
  readonly outcomes: readonly TrackerOutcome[];
}

/**
 * The page's trackers as the pictures name them, by the start of the address they send to. Only
 * Meta and TikTok are named: both say their pixels hash emails, and the Leaky Forms study saw both
 * get them before Submit.
 */
const TRACKERS_SHOWN = [
  { address: TRACKER_ADDRESSES.secondAds, company: "TikTok", detail: "Your email, hashed" },
  { address: TRACKER_ADDRESSES.adPixel, company: "Meta", detail: "Your email, hashed" },
  {
    address: TRACKER_ADDRESSES.recorder,
    company: "A session recorder",
    detail: "A recording of your typing",
  },
  {
    address: TRACKER_ADDRESSES.unlisted,
    company: "An unlisted site",
    detail: "Your password",
  },
] as const;

/** The page's size in the pictures: small, so its words and the note's stay readable in a tile. */
export const PAGE_SIZE = { width: 700, height: 330 } as const;

/** Where the note about hidden fields sits on that page, with a little room around it. */
const HIDDEN_NOTE_CLIP = { x: 294, y: 226, width: 400, height: 98 };

/** The box of the note about a held send on the first page. */
const NOTE_CLIP = { x: 304, y: 256, width: 380, height: 58 };

/** The made-up page laid out for that size, its form on the left and room for the note. */
const PAGE_STYLE = `
  .top { padding: 8px 20px; } main { width: 232px; margin: 14px 20px; padding: 14px 18px 18px; }
  main p { display: none; } h1 { font-size: 20px; margin: 0; } label { margin: 8px 0 4px; }
  input { padding: 7px 10px; } button { margin-top: 14px; padding: 9px; }
`;

/** Open the page, type as a person would, and leave the email field. */
async function typeOnPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize(PAGE_SIZE);
  await page.goto(DEMO_ADDRESS);
  await page.addStyleTag({ content: PAGE_STYLE });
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
        await route.fulfill({
          contentType: "text/html",
          body: demoPage({ dataBroker: `${TRACKER_ADDRESSES.adPixel}/` }),
        });
      } else if (address === HIDING_ADDRESS) {
        await route.fulfill({ contentType: "text/html", body: hidingPage() });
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
    const devtools = await context.newCDPSession(page);
    const largeNote = await devtools.send("Page.captureScreenshot", {
      clip: { ...NOTE_CLIP, scale: 2 },
    });
    const note = Buffer.from(largeNote.data, "base64");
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
    await popupPage.setViewportSize({ width: 320, height: 200 });
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await popupPage.waitForTimeout(500);
    const popup = await popupPage.locator("body").screenshot();

    const hiding = await context.newPage();
    await hiding.setViewportSize(PAGE_SIZE);
    await hiding.goto(HIDING_ADDRESS);
    await hiding.addStyleTag({ content: PAGE_STYLE });
    await autofill(hiding, "#name");
    await hiding.waitForTimeout(500);
    const pageWithHiddenNote = await hiding.screenshot();
    const hiddenNote = await hiding.screenshot({ clip: HIDDEN_NOTE_CLIP });

    return { pageWithNote, note, popup, pageWithHiddenNote, hiddenNote, outcomes };
  } finally {
    await context.close();
  }
}
