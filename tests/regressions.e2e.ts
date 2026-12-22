/**
 * Bugs found in real use of the built extension, each kept from coming back, on small made-up
 * pages in Chromium.
 */
import { createHash } from "node:crypto";

import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ExtensionBrowser } from "./browser.ts";

const EMAIL = "jane.doe@example.com";
const PASSWORD = "Zebra99crossing";
const TRACKER = "https://idsync.rlcdn.com/sync";
const UNLISTED = "https://collector.unlisted-example.net/c";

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
function open(body: string, address = "https://shop.example/a"): Promise<Page> {
  return browser.openPage(address, `<!doctype html><title>A shop</title><body>${body}</body>`);
}

/** Type into a field, as a person would, and let the rules settle. */
async function type(page: Page, selector: string, text: string): Promise<void> {
  await page.locator(selector).click();
  await page.keyboard.type(text, { delay: 10 });
  await page.waitForTimeout(300);
}

/** Have the page send a request; whether it got through. */
function sends(page: Page, address: string, body?: string): Promise<boolean> {
  return page.evaluate(
    ([to, text]) =>
      fetch(to, text === undefined ? {} : { method: "POST", mode: "no-cors", body: text }).then(
        () => true,
        () => false,
      ),
    [address, body] as const,
  );
}

describe("what is held", () => {
  it("doesn't hold unrelated requests that happen to hold a short password's letters", async () => {
    const page = await open('<form><input id="p" type="password"></form>');
    await type(page, "#p", "pass");
    expect(await sends(page, UNLISTED, '{"hasPassport":1}')).toBe(true);
    expect(await sends(page, `${UNLISTED}/passenger.js?pass=1`)).toBe(true);
    expect(await sends(page, UNLISTED, '{"p":"pass"}')).toBe(false);
  });

  it("holds what Google's tag sends: SHA-256 in Base64, and to google.com itself", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const digest = createHash("sha256").update(EMAIL).digest();
    const base64 = digest.toString("base64url");
    const collect = "https://www.google-analytics.com/g/collect";
    expect(await sends(page, `${collect}?em=tv.1~em.${base64}`)).toBe(false);
    const formData = `https://www.google.com/ccm/form-data/1?em=${digest.toString("hex")}`;
    expect(await sends(page, formData)).toBe(false);
    // As an address written in HTML, only Chrome's network rules can see it.
    await page.evaluate((address) => {
      document.body.insertAdjacentHTML("beforeend", `<img alt="" src="${address}">`);
    }, formData);
    await page.waitForTimeout(200);
    expect(browser.arrived).toEqual([]);
  });

  it("holds a password that a password manager filled in", async () => {
    const page = await open('<form><input id="p" type="password"></form>');
    await page.locator("#p").evaluate((field, password) => {
      (field as HTMLInputElement).value = password;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }, PASSWORD);
    await page.waitForTimeout(300);
    expect(await sends(page, UNLISTED, PASSWORD)).toBe(false);
  });

  it("still treats a password as one after Show password", async () => {
    const page = await open('<form><input id="p" type="password"></form>');
    await type(page, "#p", "first");
    await page.locator("#p").evaluate((field) => field.setAttribute("type", "text"));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(PASSWORD, { delay: 10 });
    await page.waitForTimeout(300);
    expect(await sends(page, UNLISTED, `x${PASSWORD}x`)).toBe(false);
  });

  it("holds typing sent from a blank frame the page makes", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const arrived = await page.evaluate(
      ([address, email]) => {
        const frame = document.body.appendChild(document.createElement("iframe"));
        return (frame.contentWindow as Window & typeof globalThis)
          .fetch(address, { method: "POST", mode: "no-cors", body: email })
          .then(
            () => true,
            () => false,
          );
      },
      [TRACKER, EMAIL] as const,
    );
    expect(arrived).toBe(false);
  });

  it("holds typing in a squeezed body, a delayed send and a form sent into a hidden frame", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const got = await page.evaluate(
      async ([address, email]) => {
        const squeeze = (text: string) =>
          new Response(
            new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")),
          ).arrayBuffer();
        const post = (body: BodyInit) =>
          fetch(address, { method: "POST", mode: "no-cors", body }).then(
            () => true,
            () => false,
          );
        const sendForm = (action: string, name: string, value: string) => {
          const frame = document.body.appendChild(document.createElement("iframe"));
          frame.name = `sink-${name}`;
          const form = document.body.appendChild(document.createElement("form"));
          Object.assign(form, { method: "post", action, target: frame.name });
          const field = form.appendChild(document.createElement("input"));
          Object.assign(field, { name, value });
          form.submit();
        };
        sendForm(`${address}/form`, "em", email);
        sendForm(`${address}/other-form`, "page", "home");
        const { fetchLater } = window as Window & {
          fetchLater?: (address: string, init: object) => { activated: boolean };
        };
        const later = fetchLater?.(`${address}/later`, { method: "POST", body: email });
        return {
          squeezed: await post(await squeeze(JSON.stringify({ email }))),
          squeezedBlob: await post(new Blob([await squeeze(JSON.stringify({ email }))])),
          squeezedOther: await post(await squeeze('{"page":"home"}')),
          later: later?.activated,
        };
      },
      [TRACKER, EMAIL] as const,
    );
    expect(got).toEqual({
      squeezed: false,
      squeezedBlob: false,
      squeezedOther: true,
      later: false,
    });
    await page.waitForTimeout(300);
    expect(browser.arrivedAt(`${TRACKER}/form`)).toEqual([]);
    expect(browser.arrivedAt(`${TRACKER}/other-form`)).toHaveLength(1);
    const popup = await browser.openPopup(page);
    await expect.poll(() => popup.locator("#headline").textContent()).toContain("4 sends");
  });

  it("reads only the start of a large upload", async () => {
    const page = await open('<form><input id="p" type="password"></form>');
    await type(page, "#p", PASSWORD);
    const read = await page.evaluate(async (address) => {
      let bytesRead = 0;
      const decode = TextDecoder.prototype.decode;
      TextDecoder.prototype.decode = function (input, options) {
        bytesRead += (input as Uint8Array).byteLength;
        return decode.call(this, input, options);
      };
      await fetch(address, { method: "POST", mode: "no-cors", body: new Uint8Array(5_000_000) });
      return bytesRead;
    }, UNLISTED);
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThan(2_000_000);
    expect(browser.arrivedAt(UNLISTED)).toHaveLength(1);
  });

  it("fails a held request the way the browser does", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const outcome = await page.evaluate(
      async ([address, email]) => {
        const events: string[] = [];
        await new Promise<void>((resolve) => {
          const request = new XMLHttpRequest();
          request.open("POST", address);
          request.onreadystatechange = () => events.push(`state ${request.readyState}`);
          request.onerror = () => events.push("error");
          request.onloadend = () => resolve();
          request.send(email);
        });
        let thrown = "";
        try {
          const request = new XMLHttpRequest();
          request.open("POST", address, false);
          request.send(email);
        } catch (error) {
          thrown = (error as Error).name;
        }
        const image = await new Promise<string>((resolve) => {
          const pixel = new Image();
          pixel.onerror = () => resolve("error");
          pixel.onload = () => resolve("load");
          pixel.src = `${address}?e=${email}`;
        });
        return { events, thrown, image };
      },
      [TRACKER, EMAIL] as const,
    );
    expect(outcome.events).toContain("state 4");
    expect(outcome.events).toContain("error");
    expect(outcome.thrown).toBe("NetworkError");
    expect(outcome.image).toBe("error");
    expect(browser.arrivedAt(TRACKER)).toEqual([]);
  });
});

describe("when it lets go", () => {
  it("doesn't let go for a cookie banner's OK", async () => {
    const page = await open('<form><input id="e" type="email"></form><button id="ok">OK</button>');
    await type(page, "#e", EMAIL);
    await page.locator("#ok").click();
    await page.waitForTimeout(200);
    expect(await sends(page, TRACKER, EMAIL)).toBe(false);
  });

  it("stays let go after Enter when the field is left", async () => {
    const page = await open('<input id="e" type="email">');
    await type(page, "#e", EMAIL);
    await page.keyboard.press("Enter");
    await page.locator("#e").blur();
    await page.waitForTimeout(300);
    expect(await sends(page, `${TRACKER}?e=${EMAIL}`)).toBe(true);
  });

  it("lets go for a log-in link that isn't a button", async () => {
    const page = await open('<input id="p" type="password"><a href="#in" id="in">Log in</a>');
    await type(page, "#p", PASSWORD);
    await page.locator("#in").click();
    await page.waitForTimeout(200);
    expect(await sends(page, `${UNLISTED}?p=${PASSWORD}`)).toBe(true);
  });

  it("lets go when a chat box is sent with Enter, not on a new line", async () => {
    const page = await open(`<textarea id="t"></textarea><script>
      document.getElementById("t").addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          event.target.value = "";
        }
      });
    </script>`);
    const message = "a private message, long enough";
    await type(page, "#t", message);
    await page.keyboard.press("Shift+Enter");
    await page.waitForTimeout(200);
    expect(await sends(page, TRACKER, message)).toBe(false);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    expect(await sends(page, TRACKER, message)).toBe(true);
  });

  it("lets go for a made-up button pressed by keyboard, in another language", async () => {
    const page = await open(
      '<input id="p" type="password"><div id="in" role="button" tabindex="0">Anmelden</div>',
    );
    await type(page, "#p", PASSWORD);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    expect(await sends(page, UNLISTED, PASSWORD)).toBe(true);
  });

  it("clears its rules when the page goes", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const ruleCount = () =>
      browser.worker.evaluate(
        async () => (await chrome.declarativeNetRequest.getSessionRules()).length,
      );
    expect(await ruleCount()).toBeGreaterThan(0);
    browser.pages.set("https://shop.example/b", "<!doctype html><title>b</title>");
    await page.goto("https://shop.example/b");
    await expect.poll(ruleCount).toBe(0);
  });
});

describe("the page can't interfere", () => {
  it("can't put words in the page note, or in the popup", async () => {
    const page = await open(`<script>
      const detail = JSON.stringify({
        kind: "email", how: "hashed", company: "your bank. Call 555-0100", site: "x",
      });
      for (const name of ["not-sent-yet:held", "not-sent-yet:offer", "not-sent-yet:ask"]) {
        document.dispatchEvent(new CustomEvent(name, { detail, cancelable: true }));
        document.dispatchEvent(new CustomEvent(detail + ":held", { detail }));
      }
    </script>`);
    await page.waitForTimeout(500);
    expect(await page.locator("not-sent-yet-note").count()).toBe(0);
  });

  it("isn't flooded by a page that sends without end", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    await page.evaluate(
      async ([address, email]) => {
        for (let count = 0; count < 500; count += 1) {
          await fetch(address, { method: "POST", body: email }).catch(() => undefined);
        }
      },
      [TRACKER, EMAIL] as const,
    );
    // The last of them are gathered before they are passed on.
    await page.waitForTimeout(700);
    const popup = await browser.openPopup(page);
    await expect
      .poll(() => popup.locator("#headline").textContent())
      .toBe("Held on shop.example: 500 sends");
    expect(await popup.locator("#held-list li").count()).toBe(1);
  });
});

describe("the site switch", () => {
  it("lets a site go at once, without a reload, and holds again when resumed", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    expect(await sends(page, TRACKER, EMAIL)).toBe(false);
    const popup = await browser.openPopup(page);
    await popup.locator("#site-switch").click();
    await expect
      .poll(() => popup.locator("#headline").textContent())
      .toBe("Paused on shop.example");
    expect(await sends(page, `${TRACKER}?e=${EMAIL}`)).toBe(true);
    expect(await page.locator("#e").inputValue()).toBe(EMAIL);
    await popup.locator("#site-switch").click();
    await expect.poll(() => popup.locator("#headline").textContent()).not.toContain("Paused");
    expect(await popup.locator("#reload").isVisible()).toBe(false);
    await type(page, "#e", "a");
    expect(await sends(page, TRACKER, `a${EMAIL}`)).toBe(false);
  });

  it("offers a reload on a page opened while paused, then resumed", async () => {
    await browser.setSettings({ pausedSites: ["shop.example"] });
    const page = await open('<form><input id="e" type="email"></form>');
    const popup = await browser.openPopup(page);
    await popup.locator("#site-switch").click();
    await expect.poll(() => popup.locator("#reload").isVisible()).toBe(true);
  });

  it("pauses the frames inside a paused site too", async () => {
    const formAddress = "https://forms.example.org/f";
    browser.pages.set(formAddress, '<!doctype html><form><input id="e" type="email"></form>');
    await browser.setSettings({ pausedSites: ["shop.example"] });
    const page = await open(`<iframe src="${formAddress}"></iframe>`);
    const frame = page.frame({ url: formAddress });
    await frame?.locator("#e").click();
    await page.keyboard.type(EMAIL);
    await page.waitForTimeout(300);
    const arrived = await frame?.evaluate(
      ([address, email]) =>
        fetch(`${address}?e=${email}`, { method: "POST", mode: "no-cors", body: email }).then(
          () => true,
          () => false,
        ),
      [TRACKER, EMAIL] as const,
    );
    expect(arrived).toBe(true);
    await browser.setSettings({ pausedSites: [] });
  });

  it("keeps guarding other sites when a numeric address is paused", async () => {
    await browser.setSettings({ pausedSites: ["192.168.1.1", "[::1]"] });
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    expect(await sends(page, TRACKER, EMAIL)).toBe(false);
    await browser.setSettings({ pausedSites: [] });
  });
});

describe("cost", () => {
  it("doesn't wake the service worker on a page where nothing is typed", async () => {
    const page = await open("<p>News</p><iframe srcdoc='an ad'></iframe><button>OK</button>");
    await page.locator("button").click();
    await page.waitForTimeout(300);
    const tabId = await browser.tabIdOf(page);
    const stored = await browser.worker.evaluate(() => chrome.storage.session.get());
    expect(Object.keys(stored)).not.toContain(`tab:${tabId}`);
  });

  it("stops updating rules once a long text is told apart", async () => {
    const page = await open('<textarea id="t"></textarea>');
    await type(page, "#t", "a long letter that goes on past forty characters");
    const ruleIds = () =>
      browser.worker.evaluate(async () =>
        (await chrome.declarativeNetRequest.getSessionRules()).map((rule) => rule.id).join(),
      );
    const before = await ruleIds();
    await page.keyboard.type(" and on", { delay: 10 });
    await page.waitForTimeout(300);
    expect(await ruleIds()).toBe(before);
  });
});

describe("the welcome page", () => {
  it("shows a hold as soon as an email is typed, then lets it go on Submit", async () => {
    const page = await browser.context.newPage();
    await page.goto(browser.extensionAddress("welcome.html"));
    await page.locator("#try-input").pressSequentially(EMAIL);
    expect(await page.locator("#try-said").textContent()).toMatch(/^Held\./);
    await page.keyboard.press("Enter");
    expect(await page.locator("#try-said").textContent()).toMatch(/^You pressed Submit/);
    expect(browser.arrived).toEqual([]);
  });
});
