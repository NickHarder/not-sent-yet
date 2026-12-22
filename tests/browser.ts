/**
 * The built extension in Chromium for the end-to-end tests: each test file opens its own browser,
 * so the files run side by side. Every request is answered here, none reaches the network, and
 * those to other addresses than the made-up pages are recorded.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type BrowserContext, chromium, type Page, type Worker } from "playwright";

/** The built extension. */
const BUILT_EXTENSION_FOLDER = join(import.meta.dirname, "..", "dist");

/** A request that got through: its address and body. */
export interface Arrival {
  readonly address: string;
  readonly body: string;
}

/** A browser with the extension installed. */
export class ExtensionBrowser {
  /** Every request that got through, oldest first. */
  arrived: Arrival[] = [];
  /** The made-up pages, by address. */
  readonly pages = new Map<string, string>();

  private constructor(
    readonly context: BrowserContext,
    readonly worker: Worker,
  ) {}

  /** Start one, with its welcome page closed, and maybe with more of Chrome's switches. */
  static async open(switches: readonly string[] = []): Promise<ExtensionBrowser> {
    const context = await chromium.launchPersistentContext(
      mkdtempSync(join(tmpdir(), "not-sent-yet-profile-")),
      {
        channel: "chromium",
        locale: "en-US",
        // Requests the browser itself makes aren't answered here; nothing may reach the network.
        proxy: { server: "http://127.0.0.1:9" },
        args: [
          `--disable-extensions-except=${BUILT_EXTENSION_FOLDER}`,
          `--load-extension=${BUILT_EXTENSION_FOLDER}`,
          ...switches,
        ],
      },
    );
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const browser = new ExtensionBrowser(context, worker);
    await context.route("**/*", async (route) => {
      const request = route.request();
      const address = request.url();
      const page = browser.pages.get(address);
      if (page !== undefined) {
        await route.fulfill({ contentType: "text/html", body: page });
      } else if (address.startsWith("chrome-extension:")) {
        await route.continue();
      } else {
        browser.arrived.push({ address, body: request.postData() ?? "" });
        await route.fulfill({ status: 204, body: "" });
      }
    });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await browser.closePages();
    return browser;
  }

  /** Close every page but a blank one, which keeps the browser open. */
  async closePages(): Promise<void> {
    for (const page of this.context.pages()) {
      if (page.url() !== "about:blank") {
        await page.close();
      }
    }
  }

  /** Requests that got through to an address starting with this. */
  arrivedAt(addressStart: string): Arrival[] {
    return this.arrived.filter((request) => request.address.startsWith(addressStart));
  }

  /** Open a made-up page. */
  async openPage(address: string, html: string): Promise<Page> {
    this.pages.set(address, html);
    const page = await this.context.newPage();
    await page.goto(address);
    return page;
  }

  /** One of the extension's own pages. */
  extensionAddress(fileName: string): string {
    return new URL(fileName, this.worker.url()).href;
  }

  /** The id Chrome gave a page's tab, found through the service worker. */
  tabIdOf(page: Page): Promise<number> {
    return this.worker.evaluate(async (wanted) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((tab) => tab.url === wanted)?.id ?? -1;
    }, page.url());
  }

  /** Change settings through the service worker. */
  async setSettings(settings: Record<string, unknown>): Promise<void> {
    await this.worker.evaluate(async (wanted) => {
      const stored = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({ settings: { ...(stored.settings as object), ...wanted } });
    }, settings);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  /** The popup, as if opened on a page's tab. */
  async openPopup(page: Page): Promise<Page> {
    const popup = await this.context.newPage();
    await popup.addInitScript(
      (id) => {
        const query = chrome.tabs.query.bind(chrome.tabs);
        chrome.tabs.query = (async (info: chrome.tabs.QueryInfo) => {
          const tabs = await query({});
          return info.active === true ? tabs.filter((tab) => tab.id === id) : query(info);
        }) as typeof chrome.tabs.query;
      },
      await this.tabIdOf(page),
    );
    await popup.goto(this.extensionAddress("popup.html"));
    return popup;
  }
}
