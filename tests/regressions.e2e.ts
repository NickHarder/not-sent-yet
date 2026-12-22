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

describe("typing passed on for something else to send", () => {
  /** A worker that sends a tracker, and an unlisted site, what it is told. */
  const RELAY_WORKER = `const url = URL.createObjectURL(new Blob([\`onmessage = async ({ data }) => {
    const send = (to, body) => fetch(to, { method: "POST", mode: "no-cors", body })
      .then(() => "sent", () => "held");
    postMessage([await send("${TRACKER}", btoa(data.mail)), await send("${UNLISTED}", data.mail)]);
  }\`]));
  const relay = new Worker(url);
  window.tellWorker = (mail) => new Promise((resolve) => {
    relay.onmessage = ({ data }) => resolve(data);
    relay.postMessage({ mail });
  });`;

  it("pauses a worker's uploads to trackers, and nothing else, until Submit", async () => {
    const page = await open(
      `<form onsubmit="return false"><input id="e" type="email"><button>Send</button></form>
       <script>${RELAY_WORKER}</script>`,
    );
    const tell = (mail: string) =>
      page.evaluate(
        (text) =>
          (window as unknown as { tellWorker(mail: string): Promise<string[]> }).tellWorker(text),
        mail,
      );
    expect(await tell(EMAIL)).toEqual(["sent", "sent"]);
    await type(page, "#e", EMAIL);
    expect(await tell("nothing typed")).toEqual(["sent", "sent"]);
    expect(await tell(EMAIL)).toEqual(["held", "sent"]);
    await page.locator("button").click();
    await page.waitForTimeout(300);
    expect(await tell(EMAIL)).toEqual(["sent", "sent"]);
  });

  it("keeps a worker's messages whole and in order", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const got = await page.evaluate(async (email) => {
      const { port1, port2 } = new MessageChannel();
      const heard: unknown[] = [];
      const done = new Promise<void>((resolve) => {
        port2.onmessage = ({ data }) => {
          heard.push(data.n ?? (data as ArrayBuffer).byteLength);
          if (heard.length === 3) {
            resolve();
          }
        };
      });
      const first = { n: 1, email };
      port1.postMessage(first);
      first.n = 99;
      const bytes = new ArrayBuffer(8);
      port1.postMessage(bytes, [bytes]);
      port1.postMessage({ n: 3 });
      await done;
      return { heard, left: bytes.byteLength };
    }, EMAIL);
    expect(got).toEqual({ heard: [1, 8, 3], left: 0 });
  });

  /** Open a shop with a tracker's own frame in it, which sends home what it is told. */
  async function openWithTrackerFrame(): Promise<(text: string) => Promise<string>> {
    const frameAddress = "https://idsync.rlcdn.com/frame.html";
    browser.pages.set(
      frameAddress,
      `<script>onmessage = async ({ data, source }) => {
        const sent = await fetch("/sync", { method: "POST", body: data })
          .then(() => "sent", () => "held");
        source.postMessage(sent, "*");
      };</script>`,
    );
    const page = await open(
      `<form onsubmit="return false"><input id="e" type="email"><button>Send</button></form>
       <iframe id="t" src="${frameAddress}"></iframe>`,
    );
    const tell = (text: string) =>
      page.evaluate(
        (told) =>
          new Promise<string>((resolve) => {
            addEventListener("message", ({ data }) => resolve(data), { once: true });
            (document.querySelector("#t") as HTMLIFrameElement).contentWindow?.postMessage(
              told,
              "*",
            );
          }),
        text,
      );
    return Object.assign(tell, { page });
  }

  it("holds what a tracker's own frame was told, until Submit", async () => {
    const tell = await openWithTrackerFrame();
    const { page } = tell as unknown as { page: Page };
    expect(await tell(EMAIL)).toBe("sent");
    await type(page, "#e", EMAIL);
    expect(await tell("page seen")).toBe("sent");
    expect(await tell(btoa(EMAIL))).toBe("held");
    expect(await tell(EMAIL)).toBe("held");
    const popup = await browser.openPopup(page);
    expect(await popup.locator("body").textContent()).toContain("Email address");
    await popup.close();
    await page.bringToFront();
    await page.locator("button").click();
    await page.waitForTimeout(300);
    expect(await tell(EMAIL)).toBe("sent");
  });
});

describe("other ways of hiding and typing", () => {
  it("holds rarer disguises: double Base64, hex, backwards, codes and UTF-16", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const disguised = {
      "Base64 twice": btoa(btoa(`{"mail":"${EMAIL}"}`)),
      hex: Buffer.from(EMAIL).toString("hex"),
      backwards: [...EMAIL].reverse().join(""),
      "character codes": JSON.stringify([...Buffer.from(EMAIL)]),
      "escaped characters": EMAIL.replace("@", "\\u0040"),
      "UTF-16": Buffer.from(EMAIL, "utf16le").toString("latin1"),
    };
    for (const [name, body] of Object.entries(disguised)) {
      expect([name, await sends(page, TRACKER, body)]).toEqual([name, false]);
    }
    expect(await sends(page, TRACKER, btoa(btoa('{"mail":"none"}')))).toBe(true);
  });

  it("holds a tracker routed through the site's own address, not the site's own requests", async () => {
    const page = await open('<form><input id="e" type="email"></form>');
    await type(page, "#e", EMAIL);
    const own = "https://metrics.shop.example";
    expect(await sends(page, `${own}/g/collect?v=2&tid=G-ABC123`, `ep.mail=${EMAIL}`)).toBe(false);
    expect(await sends(page, `${own}/g/collect?v=2&tid=G-ABC123`, "en=scroll")).toBe(true);
    expect(await sends(page, "https://shop.example/tr?id=123&ev=Lead", EMAIL)).toBe(false);
    expect(await sends(page, "https://shop.example/tr", EMAIL)).toBe(true);
    expect(await sends(page, "https://shop.example/api/check-email", EMAIL)).toBe(true);
  });

  it("holds what is typed in a rich text editor until a chat box sends it", async () => {
    const page = await open(
      `<div id="chat" contenteditable="true"></div><script>
        chat.addEventListener("keydown", (event) => {
          if (event.key === "Enter") { event.preventDefault(); chat.textContent = ""; }
        });
      </script>`,
    );
    const words = "please send this to my new address";
    await type(page, "#chat", words);
    expect(await sends(page, TRACKER, words)).toBe(false);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    expect(await sends(page, TRACKER, words)).toBe(true);
  });

  it("leaves a document that was already written alone", async () => {
    const page = await open(
      `<div id="doc" contenteditable="true">${"An old text. ".repeat(40)}</div>`,
    );
    await type(page, "#doc", "one more sentence here");
    expect(await sends(page, TRACKER, "one more sentence here")).toBe(true);
  });

  it("holds what is typed in a closed shadow root, until its button is pressed", async () => {
    const page = await open(
      `<div id="host" style="display:block"></div><script>
        host.attachShadow({ mode: "closed" }).innerHTML =
          '<form onsubmit="return false"><input type="email" style="width:200px;height:30px">' +
          '<button style="width:100px;height:30px">Send</button></form>';
      </script>`,
    );
    const box = await page.locator("#host").boundingBox();
    const { x, y } = box ?? { x: 0, y: 0 };
    await page.mouse.click(x + 50, y + 15);
    await page.keyboard.type(EMAIL, { delay: 10 });
    await page.waitForTimeout(300);
    expect(await sends(page, TRACKER, EMAIL)).toBe(false);
    // As an address written in HTML, only Chrome's network rules can see it.
    await page.evaluate((address) => {
      document.body.insertAdjacentHTML("beforeend", `<img alt="" src="${address}">`);
    }, `${TRACKER}?e=${EMAIL}`);
    await page.waitForTimeout(200);
    expect(browser.arrived).toEqual([]);
    await page.mouse.click(x + 250, y + 15);
    await page.waitForTimeout(300);
    expect(await sends(page, TRACKER, EMAIL)).toBe(true);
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
