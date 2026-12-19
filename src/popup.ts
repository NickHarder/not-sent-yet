/**
 * The toolbar popup: the off switch, what was held on this tab, the switch for this site and for
 * stricter mode, and the lifetime count. What it says comes from `popup-view.ts`.
 */

import { SAVED_MEANINGS_KEY, tabStateKey } from "./background-keys.ts";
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
import {
  type MatchedRule,
  popupView,
  type SavedMeanings,
  type TabStateForPopup,
} from "./popup-view.ts";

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
const reloadRow = popupElement("reload-row", HTMLDivElement);
const reloadButton = popupElement("reload", HTMLButtonElement);
const totalLine = popupElement("total", HTMLParagraphElement);
const notedLine = popupElement("noted", HTMLParagraphElement);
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
      rulesetId: info.rule.rulesetId,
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

/** Save the settings and offer to reload the tab, since the page guard starts with a page. */
async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  reloadRow.hidden = false;
  await draw();
}

/** Read everything and draw the popup. */
async function draw(): Promise<void> {
  const [settings, tab, stored] = await Promise.all([
    readSettings(),
    currentTab(),
    chrome.storage.local.get([TOTAL_KEY, SAVED_MEANINGS_KEY, SAVED_DETAILS_KEY]),
  ]);
  const savedMeanings = (stored[SAVED_MEANINGS_KEY] as SavedMeanings | undefined) ?? {};
  const details = savedDetailsFrom(stored[SAVED_DETAILS_KEY]);
  const tabId = tab?.id;
  let state: TabStateForPopup | null = null;
  let matched: MatchedRule[] = [];
  if (tabId !== undefined) {
    const key = tabStateKey(tabId);
    const storedState = await chrome.storage.session.get(key);
    state = (storedState[key] as TabStateForPopup | undefined) ?? null;
    matched = await matchedRules(tabId);
  }
  const address = tab?.url ?? null;
  let host = "";
  try {
    host = address === null ? "" : new URL(address).hostname;
  } catch {
    host = "";
  }
  const isPaused = settings.pausedSites.some((site) => isInSite(host, site));
  const view = popupView({
    address,
    state,
    matched,
    savedMeanings,
    isOn: settings.isOn,
    isPaused,
    total: totalFrom(stored[TOTAL_KEY]),
  });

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
  siteSwitch.disabled = !settings.isOn;
  strictSwitch.disabled = !settings.isOn;
  totalLine.textContent = view.totalLine;
  notedLine.textContent = view.notedLine;
  notedLine.hidden = view.notedLine === "";
  addDetailsLine.hidden = details.emails.length + details.phones.length > 0;

  siteSwitch.onclick = () => {
    if (view.site !== null) {
      void saveSettings(withSitePaused(settings, view.site, !isPaused));
    }
  };
  strictSwitch.onclick = () => void saveSettings({ ...settings, isStrict: !settings.isStrict });
  mainSwitch.onclick = () => void saveSettings({ ...settings, isOn: !settings.isOn });
  reloadButton.onclick = () => {
    if (tabId !== undefined) {
      void chrome.tabs.reload(tabId).then(() => window.close());
    }
  };
}

void draw();
