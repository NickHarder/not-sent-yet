/**
 * Make Not Sent Yet's promo videos into `store/`, in the family's slower, plainer style (the brand
 * guide's "Fourth update"): one form with one email box, two trackers, one thing moving at a time,
 * and every scene held long enough to read all its words.
 *
 * - `promo-trailer.mp4`: 30 seconds, 1920x1080, with music (`tools/promo-music.ts`, in A major),
 *   for the listing's YouTube video: an email is typed and Submit isn't pressed; it reaches two
 *   trackers anyway; the blade cuts the lines and the real page note says so; Submit is pressed
 *   and the form goes through; the end card.
 * - `promo-video.mp4`: 15 seconds, 1280x720, with music, for X and LinkedIn: the same story in
 *   three lines.
 * - `promo-short.mp4`: the same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok.
 *
 * Meta and TikTok are among those the Leaky Forms study (USENIX Security 2022) saw receiving
 * emails before Submit. The note is a picture of the real, built extension
 * (`tools/promo-shots.ts`). It shows when a send is held, so it comes before Submit is pressed.
 * After Submit the hold lifts for every company, so the trackers aren't in that scene. Run after
 * `npm run build`:
 *
 *     node tools/make-promo-videos.ts [--stills <directory>]
 *
 * --stills saves a still of every second of every cut and encodes nothing, to check the framing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { beatSeconds, type MusicPlan, promoMusicWav } from "./promo-music.ts";
import { DEMO_EMAIL, takeShots } from "./promo-shots.ts";
import {
  cornerIconHtml,
  cornerIconShown,
  easings,
  endCardAnimations,
  endCardHtml,
  type FamilyBrand,
  type Filming,
  familyStageCss,
  film,
  pointerPath,
  pointerPresses,
  pointerSvg,
  poppedIn,
  readingSeconds,
  type StageAnimation,
  shownOnCut,
  shownPlainly,
  stageSize,
  stills,
  subtractAnimations,
  subtractStrokeHtml,
  uprightStageSize,
} from "./promo-stage.ts";
import { familyColors, familyFontFaceCss } from "./store-frames.ts";

/** The repository's root, one folder above this tool, and where the videos go. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");
const STORE_FOLDER = join(REPOSITORY_ROOT, "store");

/** Where `--stills` asks the stills to go, if it does. */
const STILLS_ARGUMENT_INDEX = process.argv.indexOf("--stills");
const STILLS_FOLDER =
  STILLS_ARGUMENT_INDEX >= 0 ? process.argv[STILLS_ARGUMENT_INDEX + 1] : undefined;

/** Not Sent Yet's ochre and butter (`src/icons/icon.svg`). */
const ACCENT_COLOR = "#7a4e0b";
const BRIGHT_ACCENT_COLOR = "#f6d67a";

/** A PNG or SVG as a data address, for an `<img>`. */
function dataAddressOf(bytes: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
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
  detail: "Stops forms leaking before you submit.",
};

/** Who the sends go to: two companies the study names. */
const COMPANIES = ["Meta", "TikTok"] as const;

/** The scenes, in order; every cut plays all of them. */
const SCENE_NAMES = ["leak", "hold", "send", "close"] as const;
type SceneName = (typeof SCENE_NAMES)[number];

/** A line of a caption: its words, and when it shows, in seconds of the video. */
interface CaptionLine {
  readonly scene: SceneName;
  readonly words: string;
  readonly from: number;
  readonly until: number;
  /** Whether it stands under another line, not in its place. */
  readonly isSecond?: boolean;
}

/** A stretch a viewer has to read: its length must allow for every word new in it. */
interface Reading {
  readonly from: number;
  readonly until: number;
  readonly words: string;
}

/** A cut of the video: its file, its stage, and when everything in it happens, in seconds. */
interface Cut {
  readonly fileName: string;
  readonly totalSeconds: number;
  readonly upright: boolean;
  readonly scale: number;
  /** When each scene starts; it ends when the next one starts. */
  readonly starts: Record<SceneName, number>;
  readonly captions: readonly CaptionLine[];
  readonly readings: readonly Reading[];
  readonly typed: readonly [number, number];
  /** When the form moves up for the trackers and they arrive, or null if they are there. */
  readonly trackersArrive: number | null;
  /** When the line to each tracker starts, one after the other. */
  readonly lines: readonly [number, number];
  /** Whether a tracker that got the email says so in words, or by a tick. */
  readonly saysInWords: boolean;
  /** When the lines start again under the hold, and when the blade cuts them. */
  readonly linesAgain: number;
  readonly blade: number;
  /** When the page note shows, or null in a cut with no time to read it. */
  readonly note: number | null;
  /** When Submit is pressed. */
  readonly press: number;
}

const TRAILER_CUT: Cut = {
  fileName: "promo-trailer.mp4",
  totalSeconds: 30,
  upright: false,
  scale: 1.5,
  starts: { leak: 0, hold: 11.5, send: 20, close: 25 },
  captions: [
    { scene: "leak", words: "You type your email.", from: 0, until: 5.5 },
    {
      scene: "leak",
      words: "You haven\u2019t pressed Submit.",
      from: 2.8,
      until: 5.5,
      isSecond: true,
    },
    { scene: "leak", words: "Some sites have already passed it on.", from: 5.5, until: 11.5 },
    { scene: "hold", words: "Not Sent Yet holds it back.", from: 11.5, until: 20 },
    { scene: "send", words: "It goes when you press Submit.", from: 20, until: 25 },
  ],
  readings: [
    {
      from: 0,
      until: 5.5,
      words: `You type your email. You haven't pressed Submit. ${DEMO_EMAIL}`,
    },
    {
      from: 5.5,
      until: 11.5,
      words: "Some sites have already passed it on. Meta TikTok Has your email",
    },
    {
      from: 11.5,
      until: 20,
      words:
        "Not Sent Yet holds it back. Meta TikTok Not sent yet: your email address was kept from TikTok.",
    },
    { from: 20, until: 25, words: "It goes when you press Submit. Thanks!" },
  ],
  typed: [0.4, 2.4],
  trackersArrive: 5.5,
  lines: [6.9, 8.7],
  saysInWords: true,
  linesAgain: 12.8,
  blade: 14,
  note: 15.6,
  press: 22.4,
};

/** The three lines of the 15-second cuts. */
const SHORT_BEATS = {
  totalSeconds: 15,
  starts: { leak: 0, hold: 5.4, send: 7.8, close: 10 },
  captions: [
    { scene: "leak", words: "You haven\u2019t pressed Submit.", from: 0, until: 5.4 },
    { scene: "leak", words: "They have your email.", from: 2.2, until: 5.4, isSecond: true },
    { scene: "hold", words: "Not Sent Yet holds it", from: 5.4, until: 7.8 },
    { scene: "send", words: "Not Sent Yet holds it", from: 7.8, until: 10 },
    { scene: "send", words: "until you press Submit.", from: 7.8, until: 10, isSecond: true },
  ],
  readings: [
    {
      from: 0,
      until: 5.4,
      words: `You haven't pressed Submit. They have your email. ${DEMO_EMAIL} Meta TikTok`,
    },
    // One sentence over two scenes.
    { from: 5.4, until: 10, words: "Not Sent Yet holds it until you press Submit." },
  ],
  typed: [0.3, 1.9],
  trackersArrive: null,
  lines: [2.7, 3.7],
  saysInWords: false,
  linesAgain: 5.6,
  blade: 6.2,
  note: null,
  press: 9,
} as const satisfies Partial<Cut>;
const SHORT_CUT: Cut = { ...SHORT_BEATS, fileName: "promo-video.mp4", upright: false, scale: 1 };
const UPRIGHT_CUT: Cut = {
  ...SHORT_BEATS,
  fileName: "promo-short.mp4",
  upright: true,
  scale: 1.5,
};

/** When a scene of a cut ends. */
function endOf(cut: Cut, sceneName: SceneName): number {
  const next = SCENE_NAMES[SCENE_NAMES.indexOf(sceneName) + 1];
  return next === undefined ? cut.totalSeconds : cut.starts[next];
}

/** Fails a cut that shows words for less time than a first-time viewer needs to read them. */
function requireTimeToRead(cut: Cut): void {
  for (const { from, until, words } of cut.readings) {
    const needed = readingSeconds(words.split(/\s+/).length);
    if (until - from < needed - 0.001) {
      throw new Error(`${cut.fileName}: ${until - from} s for "${words}", which needs ${needed} s`);
    }
  }
}

/** The music: A major, its parts on the cut's scenes; F-sharp minor under the sends. */
function musicPlanOf(cut: Cut): MusicPlan {
  return {
    totalSeconds: cut.totalSeconds,
    problemSeconds: 0,
    fixSeconds: Math.ceil((cut.blade + 0.6) / beatSeconds) * beatSeconds,
    closeSeconds: cut.starts.close,
    subtractSeconds: cut.blade,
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

/** A box on the stage, in pixels. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** How wide the typed email is in the stage's font, in pixels. */
const TYPED_WIDTH_PIXELS = 365;

/** Where things sit on a stage, wide or upright. */
interface Layout {
  readonly width: number;
  readonly height: number;
  readonly captionTops: readonly [number, number];
  /** The form, above the trackers. */
  readonly form: Box;
  /** How far the form moves to stand in the middle when it is alone. */
  readonly formAloneShift: { readonly x: number; readonly y: number };
  /** Where the pointer presses Submit, before that move. */
  readonly pressAt: { readonly x: number; readonly y: number };
  readonly trackers: readonly Box[];
  /** The line from the form to each tracker, as an SVG path. */
  readonly linePaths: readonly string[];
  /** The box the lines fill, which the blade cuts across its middle. */
  readonly linesBox: Box;
  readonly noteTop: number;
}

const WIDE_LAYOUT: Layout = {
  width: stageSize.width,
  height: stageSize.height,
  captionTops: [52, 122],
  form: { left: 225, top: 214, width: 830, height: 120 },
  formAloneShift: { x: 0, y: 82 },
  pressAt: { x: 960, y: 278 },
  trackers: [
    { left: 225, top: 450, width: 400, height: 88 },
    { left: 655, top: 450, width: 400, height: 88 },
  ],
  linePaths: ["M425 334 L425 450", "M855 334 L855 450"],
  linesBox: { left: 225, top: 334, width: 830, height: 116 },
  noteTop: 568,
};
const UPRIGHT_LAYOUT: Layout = {
  width: uprightStageSize.width,
  height: uprightStageSize.height,
  captionTops: [200, 264],
  form: { left: 60, top: 430, width: 600, height: 224 },
  formAloneShift: { x: 0, y: 60 },
  pressAt: { x: 432, y: 590 },
  trackers: [
    { left: 60, top: 850, width: 285, height: 110 },
    { left: 375, top: 850, width: 285, height: 110 },
  ],
  linePaths: ["M202 654 L202 850", "M517 654 L517 850"],
  linesBox: { left: 60, top: 654, width: 600, height: 196 },
  noteTop: 1040,
};

/** A box as CSS. */
function placed({ left, top, width, height }: Box): string {
  return `left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
}

/** The form: one email box with the email in it, and Submit. */
function formHtml(sceneName: SceneName, layout: Layout): string {
  return `<div class="at form" id="${sceneName}-form" style="${placed(layout.form)}">
    <div class="field"><span class="typed" id="${sceneName}-typed">${DEMO_EMAIL}</span><span class="caret"></span></div>
    <div class="form-button" id="${sceneName}-button">Submit${sceneName === "send" ? '<div class="at thanks" id="send-thanks">Thanks!</div>' : ""}</div>
  </div>`;
}

/** The trackers, and the lines that run to them from the form. */
function trackersHtml(sceneName: SceneName, layout: Layout, saysInWords: boolean): string {
  const lines = layout.linePaths
    .map(
      (path, index) =>
        `<path class="${sceneName}-line" id="${sceneName}-line-${index}" d="${path}" pathLength="100" />`,
    )
    .join("");
  const trackers = COMPANIES.map((company, index) => {
    const box = layout.trackers[index];
    if (box === undefined) throw new Error(`no place for ${company}`);
    const got =
      sceneName === "leak"
        ? `<span class="got" id="leak-got-${index}">${saysInWords ? "Has your email" : `<b style="font-size:44px">\u2713</b>`}</span>`
        : "";
    return `<div class="at tracker" style="${placed(box)}">${company}${got}</div>`;
  }).join("");
  const { left, top, width, height } = layout.linesBox;
  return `<div class="at" id="${sceneName}-lines" style="${placed(layout.linesBox)}">
      <svg viewBox="${left} ${top} ${width} ${height}" width="${width}" height="${height}" class="lines">${lines}</svg></div>
    <div id="${sceneName}-trackers">${trackers}</div>`;
}

/** How wide the page note is shown: twice its size on a page. */
const NOTE_WIDTH_PIXELS = 760;

/** The stage of a cut: every scene, the corner icon. */
function stageHtmlOf(cut: Cut, layout: Layout): string {
  const captions = (sceneName: SceneName): string =>
    cut.captions
      .map((line, index) =>
        line.scene === sceneName
          ? `<div class="at centered caption" id="caption-${index}" style="top:${layout.captionTops[line.isSecond ? 1 : 0]}px;opacity:0">${line.words}</div>`
          : "",
      )
      .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(layout.width, layout.height)}
  .caption { ${cut.upright ? "font-size: 50px; padding: 0; white-space: nowrap;" : ""} }
  .form { background: #fff; border-radius: 22px; padding: 30px; box-shadow: 0 24px 60px rgba(40, 36, 28, .18); }
  .field { display: flex; align-items: center; height: 76px; padding: 0 20px; border: 3px solid #2e3a35; border-radius: 12px; font-size: 32px; font-weight: 500; }
  .typed { white-space: nowrap; overflow: hidden; width: ${TYPED_WIDTH_PIXELS}px; }
  .caret { width: 3px; height: 40px; margin-left: 2px; background: #222; }
  .form-button { position: relative; margin-top: 18px; height: 70px; border-radius: 12px; overflow: hidden; background: #c0623a; color: #fff; font-size: 32px; font-weight: 700; display: grid; place-content: center; }
  .thanks { inset: 0; display: grid; place-content: center; background: #2e3a35; }
  ${cut.upright ? "" : ".form { display: flex; gap: 16px; padding: 22px; } .field { flex: 1; } .form-button { width: 220px; height: 76px; margin-top: 0; }"}
  .lines path { fill: none; stroke: ${familyColors.ink}; stroke-width: 6; stroke-dasharray: 100 100; stroke-dashoffset: 100; }
  .tracker { display: flex; align-items: center; justify-content: space-between; padding: 0 26px; border-radius: 18px; background: #fff; box-shadow: 0 10px 30px rgba(40, 36, 28, .14); font-size: 36px; font-weight: 800; letter-spacing: -0.01em; }
  .got { color: #b3261e; font-size: 28px; font-weight: 700; opacity: 0; }
  .pointer { position: absolute; left: 0; top: 0; opacity: 0; z-index: 10; }
  .pointer svg { display: block; width: 48px; height: 66px; filter: drop-shadow(0 3px 4px rgba(0, 0, 0, .35)); }
</style></head><body>
  ${cornerIconHtml(BRAND)}
  <div class="scene" id="leak">${captions("leak")}
    ${trackersHtml("leak", layout, cut.saysInWords)}
    ${formHtml("leak", layout)}
  </div>
  <div class="scene" id="hold">${captions("hold")}
    ${trackersHtml("hold", layout, cut.saysInWords)}
    ${formHtml("hold", layout)}
    ${subtractStrokeHtml("hold-stroke", BRAND, layout.linesBox)}
    ${
      cut.note === null
        ? ""
        : `<div class="at window" id="hold-note" style="left:${(layout.width - NOTE_WIDTH_PIXELS) / 2}px;top:${layout.noteTop}px;width:${NOTE_WIDTH_PIXELS}px;border-radius:20px;opacity:0"><img src="${dataAddressOf(shots.note, "image/png")}" style="display:block;width:100%" alt=""></div>`
    }
  </div>
  <div class="scene" id="send">${captions("send")}
    ${formHtml("send", layout)}
    <div class="pointer" id="pointer"><div id="pointer-press">${pointerSvg}</div></div>
  </div>
  ${endCardHtml(BRAND, cut.upright)}
  <div class="at" style="left:0;right:0;bottom:0;height:10px;background:${ACCENT_COLOR};z-index:20"></div>
</body></html>`;
}

/** How long a line takes to reach its tracker, and the form to move over, in seconds. */
const LINE_SECONDS = 0.7;
const FORM_MOVE_SECONDS = 0.6;

/** A line drawing itself from the form, all the way or part of it (in percent). */
function lineDrawn(
  selector: string,
  atSeconds: number,
  seconds: number,
  percent = 100,
): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: atSeconds, strokeDashoffset: 100, easing: "ease-in-out" },
      { at: atSeconds + seconds, strokeDashoffset: 100 - percent },
    ],
  };
}

/** Every animation of a cut. */
function animationsOf(cut: Cut, layout: Layout): StageAnimation[] {
  const { totalSeconds, starts } = cut;
  const alone = `translate(${layout.formAloneShift.x}px, ${layout.formAloneShift.y}px)`;
  const animations: StageAnimation[] = [
    cornerIconShown(starts.close),
    ...SCENE_NAMES.map((name) =>
      shownPlainly(`#${name}`, starts[name], endOf(cut, name), totalSeconds),
    ),
    ...cut.captions.map((line, index) =>
      shownPlainly(`#caption-${index}`, line.from, line.until, totalSeconds),
    ),
    {
      selector: "#leak-typed",
      keyframes: [
        { at: cut.typed[0], width: "0px", easing: `steps(${DEMO_EMAIL.length}, end)` },
        { at: cut.typed[1], width: `${TYPED_WIDTH_PIXELS}px` },
      ],
    },
  ];
  // The form moves up, then the trackers are there, then each line reaches one.
  if (cut.trackersArrive !== null) {
    animations.push(
      {
        selector: "#leak-form",
        keyframes: [
          { at: cut.trackersArrive, transform: alone, easing: easings.glide },
          { at: cut.trackersArrive + FORM_MOVE_SECONDS, transform: "none" },
        ],
      },
      shownOnCut("#leak-trackers", cut.trackersArrive + FORM_MOVE_SECONDS),
    );
  }
  cut.lines.forEach((lineAt, index) => {
    animations.push(
      lineDrawn(`#leak-line-${index}`, lineAt, LINE_SECONDS),
      shownOnCut(`#leak-got-${index}`, lineAt + LINE_SECONDS),
    );
  });
  // The same moment again, held: the lines get part of the way and are cut.
  animations.push(
    lineDrawn(".hold-line", cut.linesAgain, cut.blade - cut.linesAgain, 75),
    ...subtractAnimations("hold-stroke", cut.blade, ["#hold-lines"]),
  );
  if (cut.note !== null) {
    animations.push(poppedIn("#hold-note", cut.note, "translateY(40px)"));
  }
  // The pointer goes to Submit and presses it, and the form goes through.
  const { pressAt, formAloneShift } = layout;
  const button = { x: pressAt.x + formAloneShift.x, y: pressAt.y + formAloneShift.y };
  animations.push(
    { selector: "#send-form", keyframes: [{ at: 0, transform: alone }] },
    pointerPath("#pointer", [
      { at: starts.send, x: button.x + 110, y: button.y + 210, shown: true },
      { at: cut.press - 0.3, ...button, shown: true },
    ]),
    pointerPresses("#pointer-press", [cut.press]),
    shownOnCut("#send-thanks", cut.press + 0.2),
    ...endCardAnimations(starts.close, BRAND.detail !== null),
  );
  return animations;
}

/** Save a still of every second of a cut. */
async function saveStills(cut: Cut, filming: Filming, stillsFolder: string): Promise<void> {
  mkdirSync(stillsFolder, { recursive: true });
  const moments = Array.from({ length: cut.totalSeconds }, (_, second) => second + 0.5);
  const pictures = await stills(filming, moments);
  pictures.forEach((picture, second) => {
    const number = String(second).padStart(2, "0");
    writeFileSync(join(stillsFolder, `${cut.fileName}-${number}.png`), picture);
  });
}

for (const cut of [TRAILER_CUT, SHORT_CUT, UPRIGHT_CUT]) {
  requireTimeToRead(cut);
  const layout = cut.upright ? UPRIGHT_LAYOUT : WIDE_LAYOUT;
  const filming: Filming = {
    stageHtml: stageHtmlOf(cut, layout),
    animations: animationsOf(cut, layout),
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
