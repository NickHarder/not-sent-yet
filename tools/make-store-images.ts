/**
 * Draw the Chrome Web Store images into `store/images/` from the real, built extension, in the
 * family's shared frames (`tools/store-frames.ts`) and in the brand guide's order: (1) the effect,
 * the made-up newsletter page with the note after typing; (2) before and after, which of the
 * page's sends reached each tracker before Submit, with the extension off and on; (3) the
 * popup; (4) hidden fields, the note after autofill, with its button; (5) privacy, the closing line over four short facts.
 * Then the 440x280 small promo tile and the 1400x560 marquee tile.
 *
 * Run after `npm run build`: `node tools/make-store-images.ts` (needs Playwright's Chromium).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright";

import { type TrackerOutcome, takeShots } from "./promo-shots.ts";
import {
  cardPicture,
  croppedPicture,
  type FamilyMember,
  familyClosingLine,
  familyColors,
  familyFontFaceCss,
  marqueeTilePage,
  marqueeTileSizeInPixels,
  pictureAreaHeightInPixels,
  privacyFactsPicture,
  screenshotPage,
  screenshotSizeInPixels,
  smallTilePage,
  smallTileSizeInPixels,
} from "./store-frames.ts";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** Where the images go. */
const STORE_IMAGES_FOLDER = join(REPOSITORY_ROOT, "store", "images");

/** Not Sent Yet's ochre, as in `src/icons/icon.svg`. */
export const ACCENT_COLOR = "#7a4e0b";

/** A PNG as a data address. */
function dataAddressOf(png: Buffer): string {
  return `data:image/png;base64,${png.toString("base64")}`;
}

/**
 * One side of the before-and-after: each tracker, what it was sent, and whether it got it before
 * Submit. Built from what reached the made-up trackers in the real run.
 */
export function outcomeCardHtml(
  outcomes: readonly TrackerOutcome[],
  side: "without" | "with",
  fontSize = 24,
): string {
  const rows = outcomes
    .map((outcome) => {
      const arrived = side === "without" ? outcome.arrivedWithout : outcome.arrivedWith;
      const verdict = arrived
        ? `<span style="color:${familyColors.ink};font-weight:700">Got it</span>`
        : `<span style="color:${ACCENT_COLOR};font-weight:700">Held</span>`;
      return `<div style="display:flex;justify-content:space-between;gap:18px;padding:9px 0;border-top:1px solid ${familyColors.hairline}">
        <div><div style="font-weight:700">${outcome.company}</div><div style="color:${familyColors.muted};font-size:.84em">${outcome.detail}</div></div>
        <div style="align-self:center">${verdict}</div></div>`;
    })
    .join("");
  return `<div class="card" style="padding:14px 24px 6px;font-size:${fontSize}px;width:500px">
    <div style="font-weight:600;color:${familyColors.muted};padding-bottom:8px">Before you press Submit</div>${rows}</div>`;
}

/** The two sides together, under the family's labels. */
function beforeAfterOutcomes(outcomes: readonly TrackerOutcome[], name: string): string {
  const label = (text: string, background: string): string =>
    `<span style="display:inline-block;margin:0 0 12px;padding:6px 14px;border-radius:8px;
      background:${background};color:#fff;font-size:18px;font-weight:700">${text}</span>`;
  return `<div style="display:flex;gap:40px;align-items:flex-start">
    <div>${label(`Without ${name}`, familyColors.muted)}${outcomeCardHtml(outcomes, "without")}</div>
    <div>${label(`With ${name}`, ACCENT_COLOR)}${outcomeCardHtml(outcomes, "with")}</div>
  </div>`;
}

/** Draw one page of HTML at a size and return it as a PNG, once its pinned font has loaded. */
async function drawImage(
  page: Page,
  size: { width: number; height: number },
  pageHtml: string,
): Promise<Buffer> {
  await page.setViewportSize(size);
  await page.setContent(pageHtml);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot();
}

/** Write one image into `store/images/`. */
function writeStoreImage(fileName: string, image: Buffer): void {
  writeFileSync(join(STORE_IMAGES_FOLDER, fileName), image);
  console.log(`store/images/${fileName}`);
}

/** Draw every store image. */
async function main(): Promise<void> {
  mkdirSync(STORE_IMAGES_FOLDER, { recursive: true });
  const shots = await takeShots();
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const iconSvg = readFileSync(join(REPOSITORY_ROOT, "src/icons/icon.svg"), "utf8");
  const notSentYet: FamilyMember = {
    name: "Not Sent Yet",
    deepAccent: ACCENT_COLOR,
    iconDataUrl: `data:image/svg+xml;base64,${Buffer.from(iconSvg).toString("base64")}`,
  };
  const fontFaceCss = familyFontFaceCss(REPOSITORY_ROOT);
  const screenshot = (
    headline: string,
    subline: string | null,
    pictureHtml: string,
  ): Promise<Buffer> =>
    drawImage(
      page,
      screenshotSizeInPixels,
      screenshotPage(fontFaceCss, headline, subline, pictureHtml),
    );
  try {
    writeStoreImage(
      "screenshot-1-effect.png",
      await screenshot(
        "Type freely. Send when you mean it.",
        "Trackers don’t get what you type until you press Submit.",
        cardPicture(dataAddressOf(shots.pageWithNote), 1120, pictureAreaHeightInPixels.withSubline),
      ),
    );
    writeStoreImage(
      "screenshot-2-before-after.png",
      await screenshot(
        "Stop the sends before you submit.",
        "The same sign-up form, typed into and not yet sent.",
        beforeAfterOutcomes(shots.outcomes, notSentYet.name),
      ),
    );
    writeStoreImage(
      "screenshot-3-popup.png",
      await screenshot(
        "See what it held, and from whom.",
        "Pause any site in one click.",
        croppedPicture(
          dataAddressOf(shots.popup),
          320,
          { x: 0, y: 0, width: 320, height: 287 },
          1.8,
        ),
      ),
    );
    writeStoreImage(
      "screenshot-4-hidden-fields.png",
      await screenshot(
        "Empty the fields you can’t see.",
        "Chrome’s autofill fills in fields a page hides. Not Sent Yet clears them.",
        cardPicture(
          dataAddressOf(shots.pageWithHiddenNote),
          1120,
          pictureAreaHeightInPixels.withSubline,
        ),
      ),
    );
    writeStoreImage(
      "screenshot-5-privacy.png",
      await screenshot(
        familyClosingLine,
        null,
        privacyFactsPicture(notSentYet, [
          "Your typing in forms is never saved.",
          "No account.",
          "No requests of its own.",
          "Pause any site in one click.",
        ]),
      ),
    );
    writeStoreImage(
      "promo-tile-440x280.png",
      await drawImage(page, smallTileSizeInPixels, smallTilePage(fontFaceCss, notSentYet)),
    );
    writeStoreImage(
      "marquee-tile-1400x560.png",
      await drawImage(
        page,
        marqueeTileSizeInPixels,
        marqueeTilePage(
          fontFaceCss,
          notSentYet,
          croppedPicture(
            dataAddressOf(shots.popup),
            320,
            { x: 0, y: 0, width: 320, height: 190 },
            1.95,
          ),
        ),
      ),
    );
  } finally {
    await browser.close();
  }
}

if (process.argv[1]?.endsWith("make-store-images.ts")) {
  await main();
}
