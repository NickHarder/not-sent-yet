/**
 * The content script, in the extension's own world in every frame. It reads the settings and
 * passes them to the page guard, watches the fields itself (its trusted-event checks can't be
 * fooled by the page) so the service worker can set network rules for what is typed and remove
 * them when the form is sent, and passes the guard's reports on. In the top frame it shows the
 * page note and answers the popup. A page where nothing is typed or held sends
 * nothing, but for one question from a frame that other windows talk to and that sends to a tracker.
 */
import { type DetailKind, LONGEST_SEARCHED } from "./core/disguises.ts";
import type { HiddenDetail } from "./core/hidden-fields.ts";
import { SETTINGS_KEY, type Settings, settingsFrom } from "./core/settings.ts";
import { isInSite } from "./core/sites.ts";
import { SIGN_IN_AND_PAYMENT_DOMAINS } from "./core/trackers.ts";
import { TypedMemory } from "./core/typed-memory.ts";
import { hiddenNoteWords, PUT_BACK_WORDS, pageNoteWords } from "./core/wording.ts";
import {
  type AskAnswer,
  type AskMessage,
  type ContentMessage,
  checkTextFrom,
  type HeldMessage,
  heldMessageFrom,
  isPutBack,
  isStatusRequest,
  isTypingBegan,
  LONGEST_VALUE,
  type PageStatus,
  type PauseWorkersMessage,
  PUT_BACK,
  showHiddenNoteMessageFrom,
  showNoteMessageFrom,
  type TypedMessage,
} from "./messages.ts";
import { EVERY_FORM_KEY, watchFields } from "./page/field-watcher.ts";
import type { GuardSettings } from "./page/guard.ts";
import { openContentEnd } from "./page/guard-channel.ts";
import { HiddenFieldGuard } from "./page/hidden-field-guard.ts";
import { showPageNote } from "./page/page-note.ts";

/**
 * Fewest milliseconds between two values sent for one field. The first keystroke is sent at once,
 * so the network rules (and the pause on session recorders) are in place as typing starts; later
 * ones at most this often, and the last one always.
 */
const SEND_EVERY_MILLISECONDS = 120;

/** How long holds after the first are gathered before they are sent on, in milliseconds. */
const GATHER_HELD_MILLISECONDS = 400;

/** Most fields held at once: Chrome allows an extension only so many network rules. */
const MOST_FIELDS = 60;

const isTopFrame = window === window.top;

/** Whether anything was sent for the service worker to forget when the page goes. */
let hasSent = false;

/** Send a message to the service worker, ignoring one that is restarting or was updated. */
function send(message: ContentMessage): void {
  hasSent = true;
  try {
    chrome.runtime.sendMessage(message).catch(() => undefined);
  } catch {
    // The extension was updated or removed under this page.
  }
}

/** One field's unsent value, and when it was last passed on. */
interface FieldSending {
  message: TypedMessage;
  lastSentAt: number;
  timer: number | null;
}

/** The fields with unsent typing, by key. */
const sendings = new Map<string, FieldSending>();

/** Most values kept back until another frame asks about them. */
const MOST_UNREAD = 60;

/** What was typed here, for frames that ask. Working out disguises is slow, so only when asked. */
const typedHere = new TypedMemory();
let unread: TypedMessage[] = [];

/** What a text that another frame is about to send carries of the typing in this one. */
function findTypedHere(text: string) {
  for (const { fieldKey, formKey, kind, value } of unread) {
    typedHere.remember(fieldKey, formKey, kind, value);
  }
  unread = [];
  return typedHere.findIn([text]);
}

/** Pass a field's value on now. */
function sendField(sending: FieldSending): void {
  window.clearTimeout(sending.timer ?? undefined);
  sending.timer = null;
  sending.lastSentAt = Date.now();
  send(sending.message);
}

/** Pass a field's new value on, soon. */
function fieldTyped(fieldKey: string, formKey: string, kind: DetailKind, value: string): void {
  // Only details that trackers hash are needed whole.
  const longest = kind === "text" || kind === "password" ? LONGEST_SEARCHED : LONGEST_VALUE;
  const message: TypedMessage = {
    type: "typed",
    fieldKey,
    formKey,
    kind,
    value: value.trim().slice(0, longest),
  };
  unread = [...unread.slice(1 - MOST_UNREAD), message];
  const sending = sendings.get(fieldKey);
  if (sending === undefined) {
    if (sendings.size >= MOST_FIELDS) {
      return;
    }
    const first = { message, lastSentAt: 0, timer: null };
    sendings.set(fieldKey, first);
    sendField(first);
    return;
  }
  if (sending.message.value === message.value && sending.message.kind === kind) {
    return;
  }
  sending.message = message;
  if (sending.timer === null) {
    const wait = sending.lastSentAt + SEND_EVERY_MILLISECONDS - Date.now();
    sending.timer = window.setTimeout(() => sendField(sending), Math.max(0, wait));
  }
}

/** Release a form's fields, or every field for `*`. */
function releaseForm(formKey: string): void {
  if (formKey === EVERY_FORM_KEY) {
    typedHere.clear();
    unread = [];
  } else {
    typedHere.release(formKey);
    unread = unread.filter((message) => message.formKey !== formKey);
  }
  let isHolding = false;
  for (const [fieldKey, sending] of sendings) {
    if (formKey === EVERY_FORM_KEY || sending.message.formKey === formKey) {
      window.clearTimeout(sending.timer ?? undefined);
      sendings.delete(fieldKey);
      isHolding = true;
    }
  }
  if (isHolding) {
    send({ type: "released", formKey });
  }
}

/** Holds waiting to be sent on together, by what they say. */
const waitingHolds = new Map<string, HeldMessage>();
let heldTimer: number | null = null;

/** Send the waiting holds on, and wait for more. */
function sendHolds(): void {
  heldTimer = null;
  if (waitingHolds.size === 0) {
    return;
  }
  for (const held of waitingHolds.values()) {
    send(held);
  }
  waitingHolds.clear();
  heldTimer = window.setTimeout(sendHolds, GATHER_HELD_MILLISECONDS);
}

/** Pass a report from the page guard on: the first at once, the rest gathered. */
function reportHeld(report: unknown): void {
  const held = heldMessageFrom(report);
  if (held === null) {
    return;
  }
  const key = [held.kind, held.how, held.company, held.site].join("\n");
  const count = (waitingHolds.get(key)?.count ?? 0) + 1;
  waitingHolds.set(key, { ...held, count });
  if (heldTimer === null) {
    sendHolds();
  }
}

/** The hosts this frame sits in: its own, and those of the pages around it. */
const frameHosts = [
  location.hostname,
  ...Array.from(location.ancestorOrigins, (origin) => URL.parse(origin)?.hostname ?? ""),
];

/** Whether typing is held in this frame with these settings: pausing a site pauses its frames. */
function isActiveWith(settings: Settings): boolean {
  return (
    settings.isOn &&
    !settings.pausedSites.some((site) => frameHosts.some((host) => isInSite(host, site)))
  );
}

// Before anything else, while none of the page's scripts can have run.
const guard = openContentEnd(reportHeld, answerGuard);
let startedAt = Date.now();
// Until the settings are read, typing counts; a paused page drops it then.
let isActive = true;
let isStrict = false;
let emptiesHiddenFields = true;

/**
 * Whether something may be typed in another frame of the tab. The top frame is told when that
 * begins; a frame that came later has to ask.
 */
let mayOthersType = !isTopFrame;

/** Tell the guard the settings. */
function sendGuardSettings(): void {
  const guardSettings: GuardSettings = { isActive, isStrict, mayOthersType };
  guard.sendSettings(guardSettings);
}

/** Pass a question from the page guard to the service worker, after any typing it is about. */
async function answerGuard(question: unknown): Promise<unknown> {
  for (const sending of sendings.values()) {
    if (sending.timer !== null) {
      sendField(sending);
    }
  }
  const message = question as AskMessage | PauseWorkersMessage;
  try {
    const answer: AskAnswer | true | null = await chrome.runtime.sendMessage(message);
    if (message.type === "ask" && answer !== null && answer !== true && !answer.isTyping) {
      mayOthersType = false;
      sendGuardSettings();
    }
    return answer;
  } catch {
    // The extension was updated or removed under this page.
    return null;
  }
}

/** Take on the settings, at the start or when they change. */
function applySettings(settings: Settings): void {
  const wasActive = isActive;
  const wasStrict = isStrict;
  isActive = isActiveWith(settings);
  isStrict = settings.isStrict;
  emptiesHiddenFields = settings.emptiesHiddenFields;
  sendGuardSettings();
  if (!isActive) {
    releaseForm(EVERY_FORM_KEY);
  }
  if (!isActive || !emptiesHiddenFields) {
    hiddenFields.putBack();
  }
  if (isTopFrame && isActive !== wasActive) {
    send({ type: "active", isActive });
  }
  if (isActive && isStrict !== wasStrict) {
    sendings.forEach(sendField);
  }
}

/** How long emptied fields are gathered before they are told of: autofill fills one by one. */
const GATHER_HIDDEN_MILLISECONDS = 60;

/** What the emptied fields in this frame held, as last told and as it is now. */
let hiddenTold = "";
let hiddenNow: readonly HiddenDetail[] = [];
let hiddenTimer: number | null = null;

/** Tell the service worker what is emptied, if that changed or a form can't do without. */
function tellHidden(needed: HiddenDetail | null): void {
  window.clearTimeout(hiddenTimer ?? undefined);
  hiddenTimer = null;
  if (needed !== null || hiddenNow.join() !== hiddenTold) {
    hiddenTold = hiddenNow.join();
    send({ type: "hidden-fields", details: hiddenNow, needed });
  }
}

/** A frame of a payment or sign-in service: its hidden fields are how it passes autofill around. */
const isTrustedService = SIGN_IN_AND_PAYMENT_DOMAINS.some((domain) =>
  isInSite(location.hostname, domain),
);

// Before the fields are watched, so what is emptied never counts as typed.
const hiddenFields = new HiddenFieldGuard(window, {
  isActive: () => isActive && emptiesHiddenFields && !isTrustedService,
  changed: (details) => {
    hiddenNow = details;
    hiddenTimer ??= window.setTimeout(() => tellHidden(null), GATHER_HIDDEN_MILLISECONDS);
  },
  needed: tellHidden,
});

watchFields(window, {
  typed: (fieldKey, formKey, kind, value) => {
    if (isActive) {
      fieldTyped(fieldKey, formKey, kind, value);
    }
  },
  settled: (fieldKey) => {
    const sending = sendings.get(fieldKey);
    if (sending !== undefined && sending.timer !== null) {
      sendField(sending);
    }
  },
  pressed: releaseForm,
  submitted: releaseForm,
  closedRootOf: (element) =>
    element instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(element) : null,
});

void chrome.storage.local.get(SETTINGS_KEY).then((stored) => {
  applySettings(settingsFrom(stored[SETTINGS_KEY]));
});
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[SETTINGS_KEY] !== undefined) {
    applySettings(settingsFrom(changes[SETTINGS_KEY].newValue));
  }
});

window.addEventListener("pagehide", () => {
  if (isTopFrame && hasSent) {
    send({ type: "gone" });
  } else {
    if (sendings.size > 0) {
      send({ type: "released", formKey: EVERY_FORM_KEY });
    }
    if (hiddenNow.length > 0) {
      send({ type: "hidden-fields", details: [], needed: null });
    }
  }
});
window.addEventListener("pageshow", (event) => {
  // Back from Chrome's page cache, with the typing still in its fields.
  if (event.persisted) {
    startedAt = Date.now();
    sendings.forEach(sendField);
  }
});

chrome.runtime.onMessage.addListener((raw, sender, respond) => {
  if (sender.id !== chrome.runtime.id) {
    return false;
  }
  const asked = checkTextFrom(raw);
  if (asked !== null) {
    respond(findTypedHere(asked));
  } else if (isPutBack(raw)) {
    hiddenFields.stop();
  } else if (isTypingBegan(raw) && !mayOthersType) {
    mayOthersType = true;
    sendGuardSettings();
  }
  return false;
});

if (isTopFrame) {
  chrome.runtime.onMessage.addListener((raw, sender, respond) => {
    if (sender.id !== chrome.runtime.id) {
      return false;
    }
    if (isStatusRequest(raw)) {
      const status: PageStatus = { startedAt, needsReload: isActive && !guard.hasGuard };
      respond(status);
      return false;
    }
    const hidden = showHiddenNoteMessageFrom(raw);
    if (hidden !== null) {
      showPageNote(document, hiddenNoteWords(hidden.details, hidden.isNeeded), {
        words: PUT_BACK_WORDS,
        onPress: () => send(PUT_BACK),
      });
    }
    const note = showNoteMessageFrom(raw);
    if (note !== null) {
      showPageNote(document, pageNoteWords(note.kind, note.company));
    }
    return false;
  });
}
