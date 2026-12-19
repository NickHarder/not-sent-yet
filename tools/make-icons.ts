/**
 * Draw the icon's SVG sources into the PNGs the manifest names, `src/icons/icon-<size>.png`. The
 * 16-pixel toolbar icon is drawn from `icon-small.svg`, whose square fills the canvas and whose
 * arrow is bolder; the others from `icon.svg`,
 * the family's 96-pixel rounded square centred in 128, as the Chrome Web Store's image guidelines
 * ask. Grey 16 and 32 pixel copies (`icon-off-*.png`) show the extension switched off or paused.
 * The PNGs are committed, so the build
 * never needs a browser.
 *
 * Run after changing an SVG: `node tools/make-icons.ts` (needs Playwright's Chromium).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "playwright";

/** Where the icon sources and PNGs are. */
const ICON_FOLDER = join(import.meta.dirname, "..", "src", "icons");

/** Every size the manifest names, in pixels. */
const ICON_SIZES_PIXELS = [16, 32, 48, 128] as const;

/** Below this size, in pixels, the simpler drawing is used. */
const SMALL_DRAWING_BELOW_PIXELS = 32;

/** The grey the "off" icons use in place of the accents, so off reads without colour too. */
const OFF_COLOURS: Record<string, string> = { "#7a4e0b": "#80838c", "#f6d67a": "#d3d5da" };

/** Return the SVG file drawn at a size. */
function svgFileNameForSize(sizePixels: number): string {
  return sizePixels < SMALL_DRAWING_BELOW_PIXELS ? "icon-small.svg" : "icon.svg";
}

const browser = await chromium.launch();
try {
  const drawings = [
    ...ICON_SIZES_PIXELS.map((sizePixels) => ({ sizePixels, variant: "" })),
    { sizePixels: 16, variant: "-off" },
    { sizePixels: 32, variant: "-off" },
  ];
  for (const { sizePixels, variant } of drawings) {
    let svgText = readFileSync(join(ICON_FOLDER, svgFileNameForSize(sizePixels)), "utf8");
    if (variant === "-off") {
      for (const [colour, grey] of Object.entries(OFF_COLOURS)) {
        svgText = svgText.replaceAll(colour, grey);
      }
    }
    const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svgText).toString("base64")}`;
    const page = await browser.newPage({
      viewport: { width: sizePixels, height: sizePixels },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}</style><img src="${svgDataUrl}" width="${sizePixels}" height="${sizePixels}">`,
    );
    await page.screenshot({
      path: join(ICON_FOLDER, `icon${variant}-${sizePixels}.png`),
      omitBackground: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(
  `icons: ${ICON_SIZES_PIXELS.join(", ")} px and the off icons written to ${ICON_FOLDER}`,
);
