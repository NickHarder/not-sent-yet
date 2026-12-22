/**
 * The toolbar popup: the off switch, what was held on this tab, the switch for this site and for
 * stricter mode, and the lifetime count. What it says comes from `popup-view.ts`.
 */

import { countedKey, tabStateKey } from "./background-keys.ts";
import { HIDDEN_DETAILS, type HiddenDetail } from "./core/hidden-fields.ts";
import { SAVED_DETAILS_KEY, savedDetailsFrom } from "./core/saved-details.ts";
import {
  SETTINGS_KEY,
  type Settings,
  settingsFrom,
  TOTAL_KEY,
  totalFrom,
  withSitePaused,
} from "./core/settings.ts";
import { isInSite } from "./core/sites.ts";
import type { HeldEntry } from "./core/wording.ts";
import { type PageStatus, PUT_BACK, STATUS_REQUEST } from "./messages.ts";
import { countOf, heldEntries, type MatchedRule, popupView } from "./popup-view.ts";

/** Thrown when the popup's page lacks an element its script draws into. */
class PopupElementMissingError extends Error {
  override readonly name = "PopupElementMissingError";
}

/** Return the popup's element with this id, of the expected kind. */
function popupElement<ElementKind extends HTMLElement>(
  elementId: string,
  elementKind: new () => ElementKind,
): ElementKind {
  const element = document.getElementById(elementId);
  if (!(element instanceof elementKind)) {
    throw new PopupElementMissingError(`popup.html has no #${elementId}: rebuild the extension.`);
  }
  return element;
}

const mainSwitch = popupElement("switch", HTMLButtonElement);
const headline = popupElement("headline", HTMLHeadingElement);
const subline = popupElement("subline", HTMLParagraphElement);
const heldList = popupElement("held-list", HTMLUListElement);
const siteSection = popupElement("site-section", HTMLElement);
const siteSwitch = popupElement("site-switch", HTMLButtonElement);
const siteLabel = popupElement("site-label", HTMLSpanElement);
const strictSwitch = popupElement("strict-switch", HTMLButtonElement);
const reloadButton = popupElement("reload", HTMLButtonElement);
const totalLine = popupElement("total", HTMLParagraphElement);
const notedLine = popupElement("noted", HTMLParagraphElement);
const hiddenSection = popupElement("hidden-fields", HTMLDivElement);
const hiddenLine = popupElement("hidden-line", HTMLParagraphElement);
const putBackButton = popupElement("put-back", HTMLButtonElement);
const addDetailsLine = popupElement("add-details", HTMLParagraphElement);

/** Show a switch's state in its words and its `aria-checked`. */
function showSwitch(control: HTMLButtonElement, isOn: boolean): void {
  control.setAttribute("aria-checked", isOn ? "true" : "false");
  control.textContent = isOn ? "On" : "Off";
}

/** The tab the popup was opened on. */
async function currentTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/** Chrome's network-rule matches on a tab; empty when Chrome won't say. */
async function matchedRules(tabId: number): Promise<MatchedRule[]> {
  try {
    const result = await chrome.declarativeNetRequest.getMatchedRules({ tabId });
    return result.rulesMatchedInfo.map((info) => ({
      ruleId: info.rule.ruleId,
      timeStamp: info.timeStamp,
    }));
  } catch {
    return [];
  }
}

/** Read the settings. */
async function readSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return settingsFrom(stored[SETTINGS_KEY]);
}

/** Ask the page how it stands; null when Not Sent Yet isn't running in it. */
async function pageStatus(tabId: number): Promise<PageStatus | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, STATUS_REQUEST, { frameId: 0 })) ?? null;
  } catch {
    return null;
  }
}

/** How long a page takes to act on changed settings before it is asked again, in milliseconds. */
const SETTLING_MILLISECONDS = 150;

/** Save the settings, which the page applies at once, and draw what it says then. */
async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  await new Promise((resolve) => setTimeout(resolve, SETTLING_MILLISECONDS));
  await draw();
}

/**
 * Add the sends Chrome's network rules held on this page to the lifetime total: only the popup may
 * ask Chrome for them. Returns the total.
 */
async function totalWithMatches(
  tabId: number,
  startedAt: number,
  matched: readonly MatchedRule[],
): Promise<number> {
  const key = countedKey(tabId);
  const [local, session] = await Promise.all([
    chrome.storage.local.get(TOTAL_KEY),
    chrome.storage.session.get(key),
  ]);
  const total = totalFrom(local[TOTAL_KEY]);
  const before = session[key] as { startedAt: number; count: number } | undefined;
  const count = countOf(heldEntries([], matched, startedAt));
  const added = count - (before?.startedAt === startedAt ? before.count : 0);
  if (added <= 0) {
    return total;
  }
  await chrome.storage.session.set({ [key]: { startedAt, count } });
  await chrome.storage.local.set({ [TOTAL_KEY]: total + added });
  return total + added;
}

/** Read everything and draw the popup. */
async function draw(): Promise<void> {
  const [settings, tab, stored] = await Promise.all([
    readSettings(),
    currentTab(),
    chrome.storage.local.get([TOTAL_KEY, SAVED_DETAILS_KEY]),
  ]);
  const details = savedDetailsFrom(stored[SAVED_DETAILS_KEY]);
  const tabId = tab?.id;
  let held: readonly HeldEntry[] = [];
  let hidden: readonly HiddenDetail[] = [];
  let matched: MatchedRule[] = [];
  let status: PageStatus | null = null;
  let total = totalFrom(stored[TOTAL_KEY]);
  if (tabId !== undefined) {
    const key = tabStateKey(tabId);
    const [session, matches, answer] = await Promise.all([
      chrome.storage.session.get(key),
      matchedRules(tabId),
      pageStatus(tabId),
    ]);
    const state = session[key] as
      | { held: readonly HeldEntry[]; hidden: Record<string, readonly HiddenDetail[]> }
      | undefined;
    held = state?.held ?? [];
    const inFrames = Object.values(state?.hidden ?? {}).flat();
    hidden = HIDDEN_DETAILS.filter((detail) => inFrames.includes(detail));
    matched = matches;
    status = answer;
    if (status !== null) {
      total = await totalWithMatches(tabId, status.startedAt, matched);
    }
  }
  const address = tab?.url ?? null;
  const host = (address === null ? null : URL.parse(address))?.hostname ?? "";
  const isPaused = settings.pausedSites.some((site) => isInSite(host, site));
  const { isOn } = settings;
  const view = popupView({ address, held, hidden, matched, status, isOn, isPaused, total });

  showSwitch(mainSwitch, settings.isOn);
  headline.textContent = view.headline;
  subline.textContent = view.subline;
  subline.hidden = view.subline === "";
  heldList.replaceChildren(
    ...view.lines.map((line) => {
      const item = document.createElement("li");
      const detail = document.createElement("span");
      detail.textContent = line.detail;
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = line.who;
      if (line.site !== "") {
        who.title = line.site;
      }
      item.append(detail, who);
      return item;
    }),
  );
  heldList.hidden = view.lines.length === 0;
  siteSection.hidden = view.site === null;
  siteLabel.textContent = view.site === null ? "Hold on this site" : `Hold on ${view.site}`;
  showSwitch(siteSwitch, !isPaused);
  showSwitch(strictSwitch, settings.isStrict);
  reloadButton.hidden = !view.needsReload;
  siteSwitch.disabled = !settings.isOn;
  strictSwitch.disabled = !settings.isOn;
  totalLine.textContent = view.totalLine;
  notedLine.textContent = view.notedLine;
  notedLine.hidden = view.notedLine === "";
  hiddenLine.textContent = view.hiddenLine;
  hiddenSection.hidden = view.hiddenLine === "";
  addDetailsLine.hidden = details.emails.length + details.phones.length > 0;

  siteSwitch.onclick = () => {
    if (view.site !== null) {
      void saveSettings(withSitePaused(settings, view.site, !isPaused));
    }
  };
  strictSwitch.onclick = () => void saveSettings({ ...settings, isStrict: !settings.isStrict });
  mainSwitch.onclick = () => void saveSettings({ ...settings, isOn: !settings.isOn });
  putBackButton.onclick = () => {
    if (tabId !== undefined) {
      void chrome.tabs.sendMessage(tabId, PUT_BACK).catch(() => undefined);
    }
  };
  reloadButton.onclick = () => {
    if (tabId !== undefined) {
      void chrome.tabs.reload(tabId).then(() => window.close());
    }
  };
}

// A page may still be sending as the popup opens: keep the list true.
chrome.storage.session.onChanged.addListener((changes) => {
  void currentTab().then((tab) => {
    if (tab?.id !== undefined && tabStateKey(tab.id) in changes) {
      void draw();
    }
  });
});

void draw();
