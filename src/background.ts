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

import { countedKey, tabStateKey } from "./background-keys.ts";
import { HIDDEN_DETAILS, type HiddenDetail } from "./core/hidden-fields.ts";
import {
  type NetworkRule,
  recorderRules,
  savedDetailRules,
  valueRules,
  workerRule,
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
import {
  type AskAnswer,
  type AskMessage,
  type CheckMessage,
  type ContentMessage,
  contentMessageFrom,
  type HeldMessage,
  type HiddenFieldsMessage,
  heldMessageFrom,
  type PauseWorkersMessage,
  PUT_BACK,
  type ShowHiddenNoteMessage,
  type ShowNoteMessage,
  TYPING_BEGAN,
  type TypedMessage,
} from "./messages.ts";

/** The page guard's registration id. */
const GUARD_ID = "page-guard";

/** Most different holds (a detail to a company) listed for one tab. */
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
interface TabState {
  /** Rules of each field, by `<frameId>:<fieldKey>`. */
  fields: Record<string, FieldRules>;
  /** The rules pausing session recorders and workers, while any field has unsent typing. */
  pauseRuleIds: readonly number[];
  /** The hosts whose workers are paused. */
  pausedWorkerHosts: readonly string[];
  /** Sends the page guard held on this page, one entry a detail and company, newest first. */
  held: HeldEntry[];
  /** Whether the page note was shown on this page. */
  hasShownNote: boolean;
  /** What the hidden fields held that are emptied now, by frame. */
  hidden: Record<string, readonly HiddenDetail[]>;
  /** Whether the note about them was shown on this page. */
  hasShownHiddenNote: boolean;
}

/** Where the next free rule serial number is kept. */
const NEXT_SERIAL_KEY = "nextRuleSerial";

/** The form key that releases every form in a frame, as the content script sends it. */
const EVERY_FORM_KEY = "*";

/** Read the settings. */
async function readSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return settingsFrom(stored[SETTINGS_KEY]);
}

/** Read a tab's state. */
async function readTab(tabId: number): Promise<TabState> {
  const key = tabStateKey(tabId);
  const stored = await chrome.storage.session.get(key);
  return (
    (stored[key] as TabState | undefined) ?? {
      fields: {},
      pauseRuleIds: [],
      pausedWorkerHosts: [],
      held: [],
      hasShownNote: false,
      hidden: {},
      hasShownHiddenNote: false,
    }
  );
}

/** Write a tab's state. */
async function writeTab(tabId: number, state: TabState): Promise<void> {
  await chrome.storage.session.set({ [tabStateKey(tabId)]: state });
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
    removed.push(...state.pauseRuleIds);
    state.pauseRuleIds = [];
    state.pausedWorkerHosts = [];
  }
  await updateRules([], removed);
}

/** Hold a typed value: replace its field's rules, and pause recorders in the tab. */
async function holdTyped(tabId: number, frameId: number, message: TypedMessage): Promise<void> {
  const [settings, state, stored] = await Promise.all([
    readSettings(),
    readTab(tabId),
    chrome.storage.session.get(NEXT_SERIAL_KEY),
  ]);
  let serial = Number(stored[NEXT_SERIAL_KEY] ?? 0);
  const wasTypedIn = Object.values(state.fields).some((field) => field.frameId === frameId);
  const fieldId = `${frameId}:${message.fieldKey}`;
  const removedIds = [...(state.fields[fieldId]?.ruleIds ?? [])];
  const added = valueRules(serial, tabId, message.value, message.kind, settings.isStrict);
  serial += added.length;
  if (added.length === 0) {
    delete state.fields[fieldId];
  } else {
    const ruleIds = added.map((rule) => rule.id);
    state.fields[fieldId] = { frameId, formKey: message.formKey, ruleIds };
  }
  const hasTyping = Object.keys(state.fields).length > 0;
  if (hasTyping && state.pauseRuleIds.length === 0) {
    const pauses = recorderRules(serial, tabId);
    serial += pauses.length;
    added.push(...pauses);
    state.pauseRuleIds = pauses.map((rule) => rule.id);
  } else if (!hasTyping) {
    removedIds.push(...state.pauseRuleIds);
    state.pauseRuleIds = [];
    state.pausedWorkerHosts = [];
  }
  if (added.length > 0 || removedIds.length > 0) {
    await updateRules(added, removedIds);
    await chrome.storage.session.set({
      [tabStateKey(tabId)]: state,
      [NEXT_SERIAL_KEY]: serial,
    });
  }
  if (!wasTypedIn && state.fields[fieldId] !== undefined) {
    await chrome.tabs.sendMessage(tabId, TYPING_BEGAN).catch(() => undefined);
  }
}

/** Pause uploads to trackers from a host's workers in a tab, until its typing is sent. */
async function pauseWorkers(tabId: number, { host }: PauseWorkersMessage): Promise<true> {
  const state = await readTab(tabId);
  if (Object.keys(state.fields).length === 0 || state.pausedWorkerHosts.includes(host)) {
    return true;
  }
  const stored = await chrome.storage.session.get(NEXT_SERIAL_KEY);
  const serial = Number(stored[NEXT_SERIAL_KEY] ?? 0);
  const rule = workerRule(serial, tabId, host);
  await updateRules([rule], []);
  state.pauseRuleIds = [...state.pauseRuleIds, rule.id];
  state.pausedWorkerHosts = [...state.pausedWorkerHosts, host];
  await chrome.storage.session.set({
    [tabStateKey(tabId)]: state,
    [NEXT_SERIAL_KEY]: serial + 1,
  });
  return true;
}

/**
 * Ask the frames where something is typed whether a text another frame is about to send carries it.
 * The typing itself never leaves the frame it is in.
 */
async function askFrames(tabId: number, frameId: number, message: AskMessage): Promise<AskAnswer> {
  const { fields } = await readTab(tabId);
  const frameIds = new Set(Object.values(fields).map((field) => field.frameId));
  frameIds.delete(frameId);
  const check: CheckMessage = { type: "check", text: message.text };
  for (const typedIn of frameIds) {
    const found = await chrome.tabs
      .sendMessage(tabId, check, { frameId: typedIn })
      .catch(() => undefined);
    const held = heldMessageFrom({ ...found, company: message.company, site: message.site });
    if (held !== null) {
      await recordHeld(tabId, held);
      return { isTyping: true, isHeld: true };
    }
  }
  return { isTyping: frameIds.size > 0, isHeld: false };
}

/** Forget a tab: its rules and its state. */
async function forgetTab(tabId: number): Promise<void> {
  await releaseFields(await readTab(tabId), () => true);
  await chrome.storage.session.remove([tabStateKey(tabId), countedKey(tabId)]);
}

/** List some held sends, count them on the icon and in the total, and show the page note once. */
async function recordHeld(tabId: number, message: HeldMessage): Promise<void> {
  const { kind, how, company, site, count } = message;
  const state = await readTab(tabId);
  const isSame = (entry: HeldEntry): boolean =>
    entry.kind === kind && entry.how === how && entry.company === company && entry.site === site;
  const before = state.held.find(isSame)?.count ?? 0;
  const entry: HeldEntry = { kind, how, company, site, at: Date.now(), count: before + count };
  state.held = [entry, ...state.held.filter((other) => !isSame(other))].slice(0, MOST_HELD_LISTED);
  const isFirst = !state.hasShownNote;
  state.hasShownNote = true;
  await writeTab(tabId, state);
  const stored = await chrome.storage.local.get([TOTAL_KEY, SETTINGS_KEY]);
  await chrome.storage.local.set({ [TOTAL_KEY]: totalFrom(stored[TOTAL_KEY]) + count });
  await chrome.declarativeNetRequest.setExtensionActionOptions({
    tabUpdate: { tabId, increment: count },
  });
  if (isFirst && settingsFrom(stored[SETTINGS_KEY]).showsPageNote) {
    const note: ShowNoteMessage = { type: "show-note", kind, company };
    await chrome.tabs.sendMessage(tabId, note, { frameId: 0 }).catch(() => undefined);
  }
}

/** Keep what a frame's emptied fields held, for the popup, and say so on the page once. */
async function recordHidden(
  tabId: number,
  frameId: number,
  { details, needed }: HiddenFieldsMessage,
): Promise<void> {
  const state = await readTab(tabId);
  if (details.length === 0) {
    delete state.hidden[frameId];
  } else {
    state.hidden[frameId] = details;
  }
  // A form that won't go without one says so whatever the setting: it would look stuck.
  const isShown =
    details.length > 0 &&
    (needed !== null || (!state.hasShownHiddenNote && (await readSettings()).showsPageNote));
  state.hasShownHiddenNote ||= isShown;
  await writeTab(tabId, state);
  if (isShown) {
    const all = Object.values(state.hidden).flat();
    const note: ShowHiddenNoteMessage = {
      type: "show-hidden-note",
      details: needed === null ? HIDDEN_DETAILS.filter((detail) => all.includes(detail)) : [needed],
      isNeeded: needed !== null,
    };
    await chrome.tabs.sendMessage(tabId, note, { frameId: 0 }).catch(() => undefined);
  }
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
async function handle(
  message: ContentMessage,
  tabId: number,
  frameId: number,
): Promise<AskAnswer | true | null> {
  switch (message.type) {
    case "active":
      await showIconState(message.isActive, tabId);
      if (!message.isActive) {
        await forgetTab(tabId);
      }
      return null;
    case "typed":
      await holdTyped(tabId, frameId, message);
      return null;
    case "released": {
      const state = await readTab(tabId);
      if (Object.keys(state.fields).length === 0) {
        return null;
      }
      await releaseFields(
        state,
        (fieldRules) =>
          fieldRules.frameId === frameId &&
          (message.formKey === EVERY_FORM_KEY || fieldRules.formKey === message.formKey),
      );
      await writeTab(tabId, state);
      return null;
    }
    case "held":
      await recordHeld(tabId, message);
      return null;
    case "gone":
      await forgetTab(tabId);
      return null;
    case "pause-workers":
      return pauseWorkers(tabId, message);
    case "hidden-fields":
      await recordHidden(tabId, frameId, message);
      return null;
    case "put-back":
      await chrome.tabs.sendMessage(tabId, PUT_BACK).catch(() => undefined);
      return null;
    case "ask":
      return askFrames(tabId, frameId, message);
  }
}

/** Register the page guard for the current settings, or unregister it when switched off. */
async function registerGuard(settings: Settings): Promise<void> {
  const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [GUARD_ID] });
  if (!settings.isOn) {
    if (registered !== undefined) {
      await chrome.scripting.unregisterContentScripts({ ids: [GUARD_ID] });
    }
    return;
  }
  const guard: chrome.scripting.RegisteredContentScript = {
    id: GUARD_ID,
    js: ["page-guard.js"],
    world: "MAIN",
    matches: ["<all_urls>"],
    excludeMatches: excludePatternsFor(settings.pausedSites),
    allFrames: true,
    matchOriginAsFallback: true,
    runAt: "document_start",
    persistAcrossSessions: true,
  };
  // Changed in place when it is there, so no page opens without it in between.
  await (registered === undefined
    ? chrome.scripting.registerContentScripts([guard])
    : chrome.scripting.updateContentScripts([guard]));
}

/** Replace the rules for saved details, which apply to every tab. */
async function applySavedDetails(details: SavedDetails, settings: Settings): Promise<void> {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map((rule) => rule.id),
      addRules: savedDetailRules(details, settings) as chrome.declarativeNetRequest.Rule[],
    });
  } catch (error) {
    console.warn("Not Sent Yet could not update the rules for your saved details:", error);
  }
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

chrome.runtime.onMessage.addListener((raw, sender, respond) => {
  const tabId = sender.tab?.id;
  const message = contentMessageFrom(raw);
  if (message === null || tabId === undefined || sender.id !== chrome.runtime.id) {
    return false;
  }
  const isAnswered = message.type === "ask" || message.type === "pause-workers";
  enqueue(async () => {
    const answer = await handle(message, tabId, sender.frameId ?? 0);
    if (isAnswered) {
      respond(answer);
    }
  });
  return isAnswered;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  enqueue(() => forgetTab(tabId));
});
