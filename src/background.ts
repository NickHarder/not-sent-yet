/**
 * The service worker: registers the page guard in the page's own world (or not, when switched off
 * or paused on a site), turns typed values into Chrome network rules for their tab, removes them
 * when the form is sent or the page goes, keeps each tab's list of held sends for the popup, and
 * counts holds on the toolbar icon.
 *
 * Its per-tab state is kept in `chrome.storage.session` (memory only, never on disk), so it survives
 * the worker being stopped. That state holds rule ids and words, never a typed value; the values
 * live only inside the rules, which Chrome keeps in memory and clears on restart.
 */

import { SAVED_MEANINGS_KEY, tabStateKey } from "./background-keys.ts";
import type { DetailKind } from "./core/disguises.ts";
import {
  type NetworkRule,
  type RuleMeaning,
  recorderRules,
  savedDetailRules,
  valueRules,
} from "./core/network-rules.ts";
import { SAVED_DETAILS_KEY, type SavedDetails, savedDetailsFrom } from "./core/saved-details.ts";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  type Settings,
  settingsFrom,
  TOTAL_KEY,
  totalFrom,
} from "./core/settings.ts";
import { excludePatternsFor } from "./core/sites.ts";
import type { HeldEntry } from "./core/wording.ts";
import { type ContentMessage, contentMessageFrom, type ShowNoteMessage } from "./messages.ts";

/** The page guard's registration id. */
const GUARD_ID = "page-guard";

/** Most held sends listed for one tab. */
const MOST_HELD_LISTED = 50;

/** The family's deep accent, for the count on the icon. */
const ACCENT = "#7a4e0b";

/** One field's rules in a tab. */
interface FieldRules {
  readonly frameId: number;
  readonly formKey: string;
  readonly ruleIds: readonly number[];
}

/** What the service worker keeps about one tab. */
export interface TabState {
  /** Rules of each field, by `<frameId>:<fieldKey>`. */
  fields: Record<string, FieldRules>;
  /** The rules pausing session recorders, while any field has unsent typing. */
  recorderRuleIds: number[];
  /** What every rule made for this page stands for, by rule id, kept after release for the popup. */
  meanings: Record<string, RuleMeaning>;
  /** Sends the page guard held on this page. */
  held: HeldEntry[];
  /** Whether the page note was shown on this page. */
  hasShownNote: boolean;
  /** When the page started, in milliseconds, so older rule matches are not listed. */
  startedAt: number;
}

/** Where the next free rule id is kept. */
const NEXT_RULE_ID_KEY = "nextRuleId";

/** A fresh tab state. */
function emptyTabState(): TabState {
  return {
    fields: {},
    recorderRuleIds: [],
    meanings: {},
    held: [],
    hasShownNote: false,
    startedAt: Date.now(),
  };
}

/** Read the settings. */
async function readSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return settingsFrom(stored[SETTINGS_KEY]);
}

/** Read a tab's state. */
async function readTab(tabId: number): Promise<TabState> {
  const key = tabStateKey(tabId);
  const stored = await chrome.storage.session.get(key);
  const state = stored[key] as TabState | undefined;
  return state ?? emptyTabState();
}

/** Write a tab's state. */
async function writeTab(tabId: number, state: TabState): Promise<void> {
  await chrome.storage.session.set({ [tabStateKey(tabId)]: state });
}

/** Take `count` fresh rule ids. */
async function takeRuleIds(count: number): Promise<number> {
  const stored = await chrome.storage.session.get(NEXT_RULE_ID_KEY);
  const first =
    typeof stored[NEXT_RULE_ID_KEY] === "number" ? (stored[NEXT_RULE_ID_KEY] as number) : 1;
  await chrome.storage.session.set({ [NEXT_RULE_ID_KEY]: first + count });
  return first;
}

/** Add and remove session rules, ignoring failure (a full rule budget only weakens the second layer). */
async function updateRules(
  added: readonly NetworkRule[],
  removedIds: readonly number[],
): Promise<void> {
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      addRules: added as chrome.declarativeNetRequest.Rule[],
      removeRuleIds: [...removedIds],
    });
  } catch (error) {
    console.warn("Not Sent Yet could not update its network rules:", error);
  }
}

/** Remove the rules of fields that match, and the recorder pause when nothing is left. */
async function releaseFields(
  state: TabState,
  isReleased: (fieldRules: FieldRules) => boolean,
): Promise<void> {
  const removed: number[] = [];
  for (const [fieldId, fieldRules] of Object.entries(state.fields)) {
    if (isReleased(fieldRules)) {
      removed.push(...fieldRules.ruleIds);
      delete state.fields[fieldId];
    }
  }
  if (Object.keys(state.fields).length === 0) {
    removed.push(...state.recorderRuleIds);
    state.recorderRuleIds = [];
  }
  await updateRules([], removed);
}

/** Hold a typed value: replace its field's rules, and pause recorders in the tab. */
async function holdTyped(
  tabId: number,
  frameId: number,
  message: { fieldKey: string; formKey: string; kind: DetailKind; value: string },
): Promise<void> {
  const settings = await readSettings();
  const state = await readTab(tabId);
  const fieldId = `${frameId}:${message.fieldKey}`;
  const oldIds = state.fields[fieldId]?.ruleIds ?? [];
  const firstId = await takeRuleIds(64);
  const made = valueRules(firstId, tabId, message.value, message.kind, settings.isStrict);
  const added = made.map((item) => item.rule);
  if (state.recorderRuleIds.length === 0 && made.length > 0) {
    const recorders = recorderRules(await takeRuleIds(64), tabId);
    added.push(...recorders.map((item) => item.rule));
    state.recorderRuleIds = recorders.map((item) => item.rule.id);
    for (const item of recorders) {
      state.meanings[String(item.rule.id)] = item.meaning;
    }
  }
  for (const item of made) {
    state.meanings[String(item.rule.id)] = item.meaning;
  }
  if (made.length === 0) {
    delete state.fields[fieldId];
  } else {
    state.fields[fieldId] = {
      frameId,
      formKey: message.formKey,
      ruleIds: made.map((item) => item.rule.id),
    };
  }
  await updateRules(added, oldIds);
  if (Object.keys(state.fields).length === 0 && state.recorderRuleIds.length > 0) {
    await updateRules([], state.recorderRuleIds);
    state.recorderRuleIds = [];
  }
  await writeTab(tabId, state);
}

/** Forget a tab: its rules and its state. */
async function forgetTab(tabId: number): Promise<void> {
  const state = await readTab(tabId);
  await releaseFields(state, () => true);
  await chrome.storage.session.remove(tabStateKey(tabId));
}

/** Show the icon as off (grey) for a tab, or for every tab when `tabId` is undefined. */
async function showIconState(isActive: boolean, tabId?: number): Promise<void> {
  const variant = isActive ? "" : "-off";
  const details = {
    path: { "16": `icons/icon${variant}-16.png`, "32": `icons/icon${variant}-32.png` },
    ...(tabId === undefined ? {} : { tabId }),
  };
  await chrome.action.setIcon(details);
  await chrome.action.setTitle({
    title: isActive ? "Not Sent Yet" : "Not Sent Yet (off here)",
    ...(tabId === undefined ? {} : { tabId }),
  });
}

/** Handle one message from a content script. */
async function handle(message: ContentMessage, tabId: number, frameId: number): Promise<void> {
  switch (message.type) {
    case "page-start": {
      if (frameId === 0) {
        await forgetTab(tabId);
        await writeTab(tabId, emptyTabState());
        const settings = await readSettings();
        await showIconState(settings.isOn && !message.isPaused, tabId);
      } else {
        const state = await readTab(tabId);
        await releaseFields(state, (fieldRules) => fieldRules.frameId === frameId);
        await writeTab(tabId, state);
      }
      return;
    }
    case "typed":
      await holdTyped(tabId, frameId, message);
      return;
    case "released": {
      const state = await readTab(tabId);
      await releaseFields(
        state,
        (fieldRules) =>
          fieldRules.frameId === frameId &&
          (message.formKey === "*" || fieldRules.formKey === message.formKey),
      );
      await writeTab(tabId, state);
      return;
    }
    case "held": {
      const state = await readTab(tabId);
      const entry: HeldEntry = {
        kind: message.kind,
        how: message.how,
        company: message.company,
        site: message.site,
        at: Date.now(),
      };
      state.held = [entry, ...state.held].slice(0, MOST_HELD_LISTED);
      const shouldShowNote = !state.hasShownNote;
      state.hasShownNote = true;
      await writeTab(tabId, state);
      const stored = await chrome.storage.local.get(TOTAL_KEY);
      await chrome.storage.local.set({ [TOTAL_KEY]: totalFrom(stored[TOTAL_KEY]) + 1 });
      await chrome.declarativeNetRequest.setExtensionActionOptions({
        tabUpdate: { tabId, increment: 1 },
      });
      const settings = await readSettings();
      if (shouldShowNote && settings.showsPageNote) {
        const note: ShowNoteMessage = {
          type: "show-note",
          kind: message.kind,
          company: message.company,
        };
        await chrome.tabs.sendMessage(tabId, note, { frameId: 0 }).catch(() => undefined);
      }
      return;
    }
  }
}

/** Register the page guard for the current settings, or unregister it when switched off. */
async function registerGuard(settings: Settings): Promise<void> {
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [GUARD_ID] });
  if (registered.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: [GUARD_ID] });
  }
  if (!settings.isOn) {
    return;
  }
  const excludeMatches = excludePatternsFor(settings.pausedSites);
  await chrome.scripting.registerContentScripts([
    {
      id: GUARD_ID,
      js: [settings.isStrict ? "page-guard-strict.js" : "page-guard.js"],
      world: "MAIN",
      matches: ["<all_urls>"],
      ...(excludeMatches.length > 0 ? { excludeMatches } : {}),
      allFrames: true,
      matchOriginAsFallback: true,
      runAt: "document_start",
      persistAcrossSessions: true,
    },
  ]);
}

/**
 * Replace the rules for saved details, which apply to every tab, with ones for these details and
 * settings, and keep what each stands for so the popup can name it.
 */
async function applySavedDetails(details: SavedDetails, settings: Settings): Promise<void> {
  const made = savedDetailRules(1, details, settings);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map((rule) => rule.id),
      addRules: made.map((item) => item.rule) as chrome.declarativeNetRequest.Rule[],
    });
  } catch (error) {
    console.warn("Not Sent Yet could not update the rules for your saved details:", error);
  }
  const meanings = Object.fromEntries(made.map((item) => [String(item.rule.id), item.meaning]));
  await chrome.storage.local.set({ [SAVED_MEANINGS_KEY]: meanings });
}

/** Read the saved details. */
async function readSavedDetails(): Promise<SavedDetails> {
  const stored = await chrome.storage.local.get(SAVED_DETAILS_KEY);
  return savedDetailsFrom(stored[SAVED_DETAILS_KEY]);
}

/** Apply the settings: the guard's registration, the saved details' rules, and the icon. */
async function applySettings(settings: Settings): Promise<void> {
  await registerGuard(settings);
  await applySavedDetails(await readSavedDetails(), settings);
  await showIconState(settings.isOn);
}

/** Set what never changes: the count on the icon, in the accent. */
async function setUpIcon(): Promise<void> {
  await chrome.declarativeNetRequest.setExtensionActionOptions({
    displayActionCountAsBadgeText: true,
  });
  await chrome.action.setBadgeBackgroundColor({ color: ACCENT });
  await chrome.action.setBadgeTextColor({ color: "#ffffff" });
}

/** Serialise all work, so two messages never read and write a tab's state at once. */
let queue: Promise<void> = Promise.resolve();
function enqueue(work: () => Promise<void>): void {
  queue = queue.then(work).catch((error: unknown) => console.warn("Not Sent Yet:", error));
}

chrome.runtime.onInstalled.addListener((details) => {
  enqueue(async () => {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    const settings =
      stored[SETTINGS_KEY] === undefined ? DEFAULT_SETTINGS : settingsFrom(stored[SETTINGS_KEY]);
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
    await setUpIcon();
    await applySettings(settings);
    if (details.reason === "install") {
      await chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
    }
  });
});

chrome.runtime.onStartup.addListener(() => {
  enqueue(async () => {
    await setUpIcon();
    await applySettings(await readSettings());
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }
  if (SETTINGS_KEY in changes) {
    enqueue(async () => applySettings(settingsFrom(changes[SETTINGS_KEY]?.newValue)));
  } else if (SAVED_DETAILS_KEY in changes) {
    enqueue(async () =>
      applySavedDetails(
        savedDetailsFrom(changes[SAVED_DETAILS_KEY]?.newValue),
        await readSettings(),
      ),
    );
  }
});

chrome.runtime.onMessage.addListener((raw, sender) => {
  const tabId = sender.tab?.id;
  const message = contentMessageFrom(raw);
  if (message === null || tabId === undefined || sender.id !== chrome.runtime.id) {
    return false;
  }
  enqueue(() => handle(message, tabId, sender.frameId ?? 0));
  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  enqueue(() => forgetTab(tabId));
});
