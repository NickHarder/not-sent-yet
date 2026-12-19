/**
 * Make Not Sent Yet's promo videos into `store/`, to the family's promo plan: one idea, *Type
 * freely. Send when you mean it.*, opened on the viewer's own problem rather than the logo, with
 * the family's brand codes (the icon in the corner from the first frame, the subtract blade that
 * cuts the old thing in two, the shared end card with "An extension by Nick Harder"):
 *
 * - `promo-trailer.mp4`: 40 seconds, 1920x1080, with music (`tools/promo-music.ts`, in A major),
 *   for the listing's YouTube video: an email typed into a sign-up form while lines run from it
 *   to a data broker, an ad pixel, analytics and a session recorder ("They already have your
 *   email."); the page with Not Sent Yet's note; the subtract, which cuts those lines and marks
 *   each company "Held" ("Type freely. Send when you mean it."); the popup; where it works; the
 *   end card.
 * - `promo-video.mp4`: 15 seconds, 1280x720, with music, for X and LinkedIn: the sends, the
 *   subtract, the end card.
 * - `promo-short.mp4`: the same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok.
 *
 * The companies are the ones the made-up page's trackers stand for (`tests/demo-page.ts`), the
 * number is the Leaky Forms study's (USENIX Security 2022), and the page and popup are pictures of
 * the real, built extension (`tools/promo-shots.ts`). Run after `npm run build`:
 *
 *     node tools/make-promo-videos.ts [--stills <directory>]
 *
 * --stills saves two stills of every scene of every cut and encodes nothing, to check the framing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { beatSeconds, type MusicPlan, promoMusicWav } from "./promo-music.ts";
import { DEMO_EMAIL, takeShots } from "./promo-shots.ts";
import {
  cornerIconHtml,
  cornerIconShown,
  endCardAnimations,
  endCardHtml,
  type FamilyBrand,
  type Filming,
  familyStageCss,
  film,
  flownIn,
  poppedIn,
  type StageAnimation,
  sceneShown,
  shownOnCut,
  slammedIn,
  stageSize,
  stills,
  subtractAnimations,
  subtractStrokeHtml,
  uprightStageSize,
} from "./promo-stage.ts";
import { familyFontFaceCss } from "./store-frames.ts";

/** The repository's root, one folder above this tool, and where the videos go. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");
const STORE_FOLDER = join(REPOSITORY_ROOT, "store");

/** Where `--stills` asks the stills to go, if it does. */
const STILLS_ARGUMENT_INDEX = process.argv.indexOf("--stills");
const STILLS_FOLDER =
  STILLS_ARGUMENT_INDEX >= 0 ? process.argv[STILLS_ARGUMENT_INDEX + 1] : undefined;

/** Not Sent Yet's ochre and butter (`src/icons/icon.svg`), and the family's muted text. */
const MUTED_COLOR = "#666a76";
const ACCENT_COLOR = "#7a4e0b";
const BRIGHT_ACCENT_COLOR = "#f6d67a";

/** A PNG or SVG as a data address, for an `<img>`. */
function dataAddressOf(bytes: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

/** A PNG's width in CSS pixels: half its width in device pixels, from its header. */
function cssWidthOf(png: Buffer): number {
  return png.readUInt32BE(16) / 2;
}

const BRAND: FamilyBrand = {
  name: "Not Sent Yet",
  iconAddress: dataAddressOf(
    readFileSync(join(REPOSITORY_ROOT, "src/icons/icon.svg")),
    "image/svg+xml",
  ),
  deepAccent: ACCENT_COLOR,
  brightAccent: BRIGHT_ACCENT_COLOR,
  tagline: "Type freely. Send when you mean it.",
  detail: "Holds your typing from trackers until you submit.",
};

/** The companies the sends go to, as the demo page's trackers stand for them. */
const COMPANIES = [
  { name: "LiveRamp", kind: "Data broker" },
  { name: "Meta Pixel", kind: "Advertising" },
  { name: "Google Analytics", kind: "Analytics" },
  { name: "Hotjar", kind: "Session recorder" },
] as const;

/** Where people type before they send, as the sites scene's pills. */
const PLACES = ["Newsletter sign-ups", "Checkouts", "Log-ins", "Contact forms", "Quote requests"];

/** The scenes, in order; a cut plays some of them. */
const SCENE_NAMES = ["leak", "hold", "swap", "control", "sites", "close"] as const;
type SceneName = (typeof SCENE_NAMES)[number];

/** A cut of the video: when each scene starts and ends, its stage, its size and its file. */
interface Cut {
  readonly fileName: string;
  readonly totalSeconds: number;
  readonly upright: boolean;
  readonly scale: number;
  /** Each scene's start and end, in seconds; a scene a cut leaves out is absent. */
  readonly sceneSeconds: Partial<Record<SceneName, readonly [number, number]>>;
}

/** The trailer: the plan's beat sheet. */
const TRAILER_CUT: Cut = {
  fileName: "promo-trailer.mp4",
  totalSeconds: 40,
  upright: false,
  scale: 1.5,
  sceneSeconds: {
    leak: [0, 8],
    hold: [8, 14],
    swap: [14, 21],
    control: [21, 27],
    sites: [27, 33],
    close: [33, 40],
  },
};

/** The 15-second cuts: the sends, the subtract, the end card. */
const SHORT_SCENES = { leak: [0, 5.5], swap: [5.5, 10], close: [10, 15] } as const;
const SHORT_CUT: Cut = {
  fileName: "promo-video.mp4",
  totalSeconds: 15,
  upright: false,
  scale: 1,
  sceneSeconds: SHORT_SCENES,
};
const UPRIGHT_CUT: Cut = {
  fileName: "promo-short.mp4",
  totalSeconds: 15,
  upright: true,
  scale: 1.5,
  sceneSeconds: SHORT_SCENES,
};

/** The swap scene's moments, in seconds from its start in the trailer. */
const SWAP_MOMENTS = { subtract: 0.6, after: 1.2, sub: 3.2 } as const;

/** How long `flownIn` and `slammedIn` take to land, in seconds (`tools/promo-stage.ts`). */
const FLY_IN_SECONDS = 0.5;
const SLAM_SECONDS = 0.15;

/** The music: A major, its parts on the trailer's cuts; F-sharp minor under the sends. */
function musicPlanOf(cut: Cut): MusicPlan {
  const swap = cut.sceneSeconds.swap ?? [0, 0];
  const close = cut.sceneSeconds.close ?? [cut.totalSeconds, cut.totalSeconds];
  const trailerSwap = TRAILER_CUT.sceneSeconds.swap ?? [0, 7];
  const pace = (swap[1] - swap[0]) / (trailerSwap[1] - trailerSwap[0]);
  const subtractAt = swap[0] + SWAP_MOMENTS.subtract * pace;
  return {
    totalSeconds: cut.totalSeconds,
    problemSeconds: 0,
    fixSeconds: Math.ceil((subtractAt + 0.6) / beatSeconds) * beatSeconds,
    closeSeconds: close[0],
    subtractSeconds: subtractAt,
    problemChords: [
      [54, 57, 61],
      [50, 54, 57],
      [52, 56, 59],
      [49, 52, 56],
    ],
    grooveChords: [
      [57, 61, 64],
      [52, 56, 59],
      [54, 57, 61],
      [50, 54, 57],
    ],
    closingChord: [57, 61, 64],
  };
}

const shots = await takeShots();

/** A point on the stage. */
interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where things sit on a stage, wide or upright. */
interface Layout {
  readonly width: number;
  readonly height: number;
  readonly captionTop: number;
  readonly captionSize: number;
  /** The sign-up card: its box. */
  readonly form: { left: number; top: number; width: number };
  /** Where the sends leave the email field. */
  readonly from: Point;
  /** Each company chip's top-left corner, and the chips' size. */
  readonly chips: readonly Point[];
  readonly chipSize: { width: number; height: number };
  /** Whether lines run down to the chips (upright) or across (wide). */
  readonly linesRunDown: boolean;
  /** Where the line under everything goes. */
  readonly subTop: number;
}

const WIDE_LAYOUT: Layout = {
  width: stageSize.width,
  height: stageSize.height,
  captionTop: 64,
  captionSize: 56,
  form: { left: 110, top: 220, width: 470 },
  from: { x: 560, y: 360 },
  chips: [
    { x: 780, y: 176 },
    { x: 780, y: 276 },
    { x: 780, y: 376 },
    { x: 780, y: 476 },
  ],
  chipSize: { width: 390, height: 76 },
  linesRunDown: false,
  subTop: 618,
};
const UPRIGHT_LAYOUT: Layout = {
  width: uprightStageSize.width,
  height: uprightStageSize.height,
  captionTop: 170,
  captionSize: 50,
  form: { left: 70, top: 380, width: 580 },
  from: { x: 95, y: 652 },
  chips: [
    { x: 120, y: 700 },
    { x: 120, y: 790 },
    { x: 120, y: 880 },
    { x: 120, y: 970 },
  ],
  chipSize: { width: 480, height: 76 },
  linesRunDown: true,
  subTop: 1100,
};

/** The line from the email field to one chip, as an SVG path. */
function linePath(layout: Layout, chip: Point): string {
  const { from } = layout;
  if (layout.linesRunDown) {
    const end = { x: chip.x, y: chip.y + layout.chipSize.height / 2 };
    return `M${from.x} ${from.y} C${from.x} ${end.y}, ${from.x} ${end.y}, ${end.x} ${end.y}`;
  }
  const end = { x: chip.x, y: chip.y + layout.chipSize.height / 2 };
  return `M${from.x} ${from.y} C${from.x + 120} ${from.y}, ${end.x - 120} ${end.y}, ${end.x} ${end.y}`;
}

/** The sign-up card, with the email typed into it (revealed over time in the leak scene). */
function formHtml(prefix: string, layout: Layout): string {
  const { form } = layout;
  return `<div class="at form" id="${prefix}-form" style="left:${form.left}px;top:${form.top}px;width:${form.width}px">
    <div class="form-title">10% off your first order</div>
    <div class="form-label">Email address</div>
    <div class="field"><span class="typed" id="${prefix}-typed">${DEMO_EMAIL}</span><span class="caret"></span></div>
    <div class="form-button">Subscribe</div>
  </div>`;
}

/** The lines and the company chips, each chip with a "Held" tag for after the subtract. */
function sendsHtml(prefix: string, layout: Layout): string {
  const lines = layout.chips
    .map(
      (chip, chipIndex) =>
        `<path id="${prefix}-line-${chipIndex}" d="${linePath(layout, chip)}" pathLength="100" />`,
    )
    .join("");
  const chips = COMPANIES.map((company, chipIndex) => {
    const chip = layout.chips[chipIndex] ?? { x: 0, y: 0 };
    return `<div class="at chip ${prefix === "leak" ? "pop" : ""}" id="${prefix}-chip-${chipIndex}" style="left:${chip.x}px;top:${chip.y}px;width:${layout.chipSize.width}px;height:${layout.chipSize.height}px">
      <div class="chip-name">${company.name}</div><div class="chip-kind">${company.kind}</div></div>`;
  }).join("");
  return `<div class="at" id="${prefix}-lines" style="left:0;top:0;width:${layout.width}px;height:${layout.height}px">
      <svg width="${layout.width}" height="${layout.height}" class="lines">${lines}</svg></div>
    ${chips}`;
}

/** The "Held" tags over the chips, flown in together after the subtract. */
function heldTagsHtml(layout: Layout): string {
  const tags = layout.chips
    .map(
      (chip) =>
        `<div class="at held" style="left:${chip.x + layout.chipSize.width - 96}px;top:${chip.y + layout.chipSize.height / 2 - 20}px">Held</div>`,
    )
    .join("");
  return `<div class="at" id="swap-held" style="left:0;top:0;width:${layout.width}px;height:${layout.height}px;opacity:0">${tags}</div>`;
}

/** The page with the note on the right of the wide stage, and the popup. */
const PAGE_WIDTH_PIXELS = 720;
const POPUP_SCALE = 1.15;
const POPUP_WIDTH_PIXELS = cssWidthOf(shots.popup) * POPUP_SCALE;

/** What the hold scene says beside the page. */
const HOLD_LINES = [
  "From data brokers, ad pixels and recorders.",
  "Until you press Submit.",
  "Close the tab, and it never left.",
];

/** The stage for a layout: every scene, the corner icon. */
function stageHtmlOf(layout: Layout, upright: boolean): string {
  const caption = (id: string, text: string, extraStyle = ""): string =>
    `<div class="at centered caption pop" id="${id}" style="top:${layout.captionTop}px;${extraStyle}">${text}</div>`;
  const xs = layout.chips.map((chip) => chip.x);
  const ys = layout.chips.map((chip) => chip.y);
  const strokeBox = layout.linesRunDown
    ? {
        left: 40,
        top: layout.from.y + 20,
        width: layout.width - 80,
        height: Math.min(...ys) - layout.from.y - 20,
      }
    : {
        left: layout.from.x + 20,
        top: Math.min(...ys),
        width: Math.min(...xs) - layout.from.x - 40,
        height: Math.max(...ys) + layout.chipSize.height - Math.min(...ys),
      };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(layout.width, layout.height)}
  .caption { font-size: ${layout.captionSize}px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.08; padding: 0 40px; }
  .sub { font-size: 27px; font-weight: 500; color: ${MUTED_COLOR}; line-height: 1.35; padding: 0 40px; }
  .window { border-radius: 14px; overflow: hidden; box-shadow: 0 24px 60px rgba(40, 36, 28, .22); }
  .form { background: #fff; border-radius: 20px; padding: 26px 30px 30px; box-shadow: 0 24px 60px rgba(40, 36, 28, .18); font-family: system-ui, sans-serif; color: #222; }
  .form-title { font-size: 28px; font-weight: 700; margin-bottom: 18px; }
  .form-label { font-size: 18px; font-weight: 600; margin-bottom: 8px; }
  .field { display: flex; align-items: center; height: 58px; padding: 0 16px; border: 2px solid #2e3a35; border-radius: 10px; font-size: 24px; }
  .typed { white-space: nowrap; clip-path: inset(0 100% 0 0); }
  .caret { width: 2px; height: 30px; margin-left: 2px; background: #222; }
  .form-button { margin-top: 20px; height: 56px; border-radius: 10px; background: #c0623a; color: #fff; font-size: 22px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  .lines path { fill: none; stroke: ${MUTED_COLOR}; stroke-width: 4; stroke-dasharray: 100 100; stroke-dashoffset: 100; stroke-linecap: round; }
  .chip { background: #fff; border-radius: 16px; padding: 12px 20px; box-shadow: 0 10px 30px rgba(40, 36, 28, .14); }
  .chip-name { font-size: 26px; font-weight: 800; letter-spacing: -0.01em; }
  .chip-kind { font-size: 18px; font-weight: 500; color: ${MUTED_COLOR}; }
  .held { padding: 6px 16px; border-radius: 999px; background: ${ACCENT_COLOR}; color: #fff; font-size: 22px; font-weight: 800; }
  .place { display: inline-block; margin: 10px 12px; padding: 16px 28px; border-radius: 999px; background: #fff; font-size: 34px; font-weight: 700; box-shadow: 0 10px 30px rgba(40, 36, 28, .14); }
</style></head><body>
  ${cornerIconHtml(BRAND)}

  <div class="scene" id="leak">
    ${caption("leak-question", "You haven\u2019t pressed Submit.")}
    ${caption("leak-answer", "They already have your email.")}
    ${formHtml("leak", layout)}
    ${sendsHtml("leak", layout)}
    <div class="at centered sub pop" id="leak-sub" style="top:${layout.subTop}px">2,950 of the top 100,000 sites do this.<br><span style="font-size:.7em">Leaky Forms study, USENIX Security 2022</span></div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="hold">
    <div class="at" style="left:70px;top:170px;width:420px">
      <div class="caption pop" id="hold-caption" style="padding:0">Not Sent Yet holds it.</div>
      ${HOLD_LINES.map((line, lineIndex) => `<div class="sub pop" id="hold-line-${lineIndex}" style="padding:0;margin-top:${lineIndex === 0 ? 36 : 14}px">${line}</div>`).join("")}
    </div>
    <img class="at window pop" id="hold-page" src="${dataAddressOf(shots.pageWithNote, "image/png")}" style="left:${1280 - 60 - PAGE_WIDTH_PIXELS}px;top:70px;width:${PAGE_WIDTH_PIXELS}px" alt="">
  </div>`
  }

  <div class="scene" id="swap">
    ${formHtml("swap", layout)}
    ${sendsHtml("swap", layout)}
    ${heldTagsHtml(layout)}
    ${subtractStrokeHtml("swap-stroke", BRAND, strokeBox)}
    ${caption("swap-caption", "Type freely. Send when you mean it.")}
    <div class="at centered sub pop" id="swap-sub" style="top:${layout.subTop}px">Held until you press Submit. Then the site works as usual.</div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="control">
    <div class="at" style="left:80px;top:170px;width:${1280 - 80 - POPUP_WIDTH_PIXELS - 110}px">
      <div class="caption pop" id="control-caption" style="padding:0">See what it held, and from whom.</div>
      <div class="sub pop" id="control-sub" style="padding:0;margin-top:28px">Pause any site in one click.</div>
    </div>
    <img class="at window pop" id="control-popup" src="${dataAddressOf(shots.popup, "image/png")}" style="left:${1280 - 80 - POPUP_WIDTH_PIXELS}px;top:60px;width:${POPUP_WIDTH_PIXELS}px" alt="">
  </div>

  <div class="scene" id="sites">
    ${caption("sites-caption", "Wherever you type before you send.")}
    <div class="at centered" style="top:220px;padding:0 110px">
      ${PLACES.map((name, placeIndex) => `<span class="place pop" id="place-${placeIndex}">${name}</span>`).join("")}
    </div>
    <div class="at centered sub pop" id="sites-sub" style="top:520px">On every site, beside your ad blocker.</div>
  </div>`
  }

  ${endCardHtml(BRAND, upright)}

  <div class="at" style="left:0;right:0;bottom:0;height:10px;background:${ACCENT_COLOR};z-index:20"></div>
</body></html>`;
}

/** The email being typed: revealed a letter at a time from one time to another. */
function typedAnimation(
  selector: string,
  startSeconds: number,
  endSeconds: number,
): StageAnimation {
  return {
    selector,
    keyframes: [
      {
        at: startSeconds,
        clipPath: "inset(0 100% 0 0)",
        easing: `steps(${DEMO_EMAIL.length}, end)`,
      },
      { at: endSeconds, clipPath: "inset(0 0% 0 0)" },
    ],
  };
}

/** A line drawing itself from the field to its chip. */
function lineDrawn(selector: string, atSeconds: number, seconds = 0.4): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: atSeconds, strokeDashoffset: 100, easing: "ease-out" },
      { at: atSeconds + seconds, strokeDashoffset: 0 },
    ],
  };
}

/** A line already drawn, for a scene that starts with the sends under way. */
function lineShown(selector: string): StageAnimation {
  return { selector, keyframes: [{ at: 0, strokeDashoffset: 0 }] };
}

/** Every animation of a cut. A scene's moments are seconds from its start in the trailer. */
function animationsOf(cut: Cut): StageAnimation[] {
  const animations: StageAnimation[] = [];
  const closeStart = cut.sceneSeconds.close?.[0] ?? cut.totalSeconds;
  animations.push(cornerIconShown(closeStart));
  for (const sceneName of SCENE_NAMES) {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined) continue;
    const [startSeconds, endSeconds] = sceneTimes;
    const trailerTimes = TRAILER_CUT.sceneSeconds[sceneName] ?? sceneTimes;
    // A shorter cut plays a scene's moments closer together, in the same proportions.
    const pace = (endSeconds - startSeconds) / (trailerTimes[1] - trailerTimes[0]);
    const at = (trailerOffsetSeconds: number): number => startSeconds + trailerOffsetSeconds * pace;
    animations.push(sceneShown(`#${sceneName}`, startSeconds, endSeconds, cut.totalSeconds));
    if (sceneName === "leak") {
      animations.push(typedAnimation("#leak-typed", at(0.4), at(3.4)));
      // Each send at least six frames after the last, so they read as a sequence.
      const sendGap = Math.max(8 / 30, 0.75 * pace);
      const sendAt = (chipIndex: number): number => at(1.1) + chipIndex * sendGap;
      COMPANIES.forEach((_company, chipIndex) => {
        animations.push(lineDrawn(`#leak-line-${chipIndex}`, sendAt(chipIndex) - 0.3 * pace));
        animations.push(
          poppedIn(`#leak-chip-${chipIndex}`, sendAt(chipIndex), "translateX(30px) scale(.94)"),
        );
      });
      const answerAt = sendAt(COMPANIES.length) + 0.2 * pace;
      animations.push(shownUntil("#leak-question", startSeconds, answerAt));
      animations.push(slammedIn("#leak-answer", answerAt));
      animations.push(poppedIn("#leak-sub", answerAt + 0.7 * pace));
    }
    if (sceneName === "hold") {
      animations.push(shownOnCut("#hold-caption", startSeconds));
      animations.push(poppedIn("#hold-page", at(0.4), "translateY(60px) scale(.94)"));
      HOLD_LINES.forEach((_line, lineIndex) => {
        animations.push(poppedIn(`#hold-line-${lineIndex}`, at(1.6 + lineIndex * 0.9)));
      });
    }
    if (sceneName === "swap") {
      const subtractAt = at(SWAP_MOMENTS.subtract);
      animations.push({
        selector: "#swap-typed",
        keyframes: [{ at: 0, clipPath: "inset(0 0% 0 0)" }],
      });
      COMPANIES.forEach((_company, chipIndex) => {
        animations.push(lineShown(`#swap-line-${chipIndex}`));
      });
      // The sends are cut in two and fall; the "Held" tags fly in onto the companies.
      animations.push(...subtractAnimations("swap-stroke", subtractAt, ["#swap-lines"]));
      animations.push(
        flownIn("#swap-held", at(SWAP_MOMENTS.after), "translate(0, -120px) scale(1.12)"),
      );
      // The caption slams down in the frame the tags land.
      const landsAt = at(SWAP_MOMENTS.after) + FLY_IN_SECONDS;
      animations.push(slammedIn("#swap-caption", landsAt - SLAM_SECONDS));
      animations.push(poppedIn("#swap-sub", at(SWAP_MOMENTS.sub)));
    }
    if (sceneName === "control") {
      animations.push(shownOnCut("#control-caption", startSeconds));
      animations.push(poppedIn("#control-popup", at(0.4), "translateY(60px) scale(.94)"));
      animations.push(poppedIn("#control-sub", at(1.8)));
    }
    if (sceneName === "sites") {
      animations.push(shownOnCut("#sites-caption", startSeconds));
      PLACES.forEach((_name, placeIndex) => {
        animations.push(poppedIn(`#place-${placeIndex}`, at(0.6 + placeIndex * 0.35)));
      });
      animations.push(poppedIn("#sites-sub", at(2.8)));
    }
    if (sceneName === "close") {
      animations.push(...endCardAnimations(startSeconds, BRAND.detail !== null));
    }
  }
  return animations;
}

/** Shows an element at once from one time and hides it at once at another. */
function shownUntil(selector: string, startSeconds: number, endSeconds: number): StageAnimation {
  return {
    selector,
    keyframes: [
      ...(startSeconds > 0 ? [{ at: startSeconds - 0.001, opacity: 0 }] : []),
      { at: startSeconds, opacity: 1 },
      { at: endSeconds - 0.001, opacity: 1 },
      { at: endSeconds, opacity: 0 },
    ],
  };
}

/** Save two stills of every scene of a cut. */
async function saveStills(cut: Cut, filming: Filming, stillsFolder: string): Promise<void> {
  mkdirSync(stillsFolder, { recursive: true });
  const moments = SCENE_NAMES.flatMap((sceneName) => {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined) return [];
    const [startSeconds, endSeconds] = sceneTimes;
    return [
      { name: `${sceneName}-a`, seconds: startSeconds + (endSeconds - startSeconds) * 0.3 },
      { name: `${sceneName}-b`, seconds: endSeconds - 0.3 },
    ];
  });
  const pictures = await stills(
    filming,
    moments.map((moment) => moment.seconds),
  );
  pictures.forEach((picture, pictureIndex) => {
    const moment = moments[pictureIndex];
    if (moment !== undefined) {
      writeFileSync(join(stillsFolder, `${cut.fileName}-${moment.name}.png`), picture);
    }
  });
}

for (const cut of [TRAILER_CUT, SHORT_CUT, UPRIGHT_CUT]) {
  const layout = cut.upright ? UPRIGHT_LAYOUT : WIDE_LAYOUT;
  const filming: Filming = {
    stageHtml: stageHtmlOf(layout, cut.upright),
    animations: animationsOf(cut),
    totalSeconds: cut.totalSeconds,
    framesPerSecond: 30,
    scale: cut.scale,
    outputPath: join(STORE_FOLDER, cut.fileName),
    ...(cut.upright ? { stage: uprightStageSize } : {}),
    ...(STILLS_FOLDER === undefined ? { musicWav: promoMusicWav(musicPlanOf(cut)) } : {}),
  };
  if (STILLS_FOLDER !== undefined) {
    await saveStills(cut, filming, STILLS_FOLDER);
    continue;
  }
  await film(filming);
  console.log(`store/${cut.fileName}`);
}
