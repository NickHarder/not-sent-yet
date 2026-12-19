/**
 * The content script, in the extension's own world in every frame. It reads the settings, tells
 * the service worker the page started, and watches the fields itself (its trusted-event checks
 * can't be fooled by the page) so the service worker can set network rules for what is typed and
 * remove them when the form is sent. It passes the page guard's hold reports on, and in the top
 * frame shows the page note when the service worker asks.
 */
import { SETTINGS_KEY, settingsFrom } from "./core/settings.ts";
import { isInSite } from "./core/sites.ts";
import { pageNoteWords } from "./core/wording.ts";
import { type ContentMessage, heldMessageFrom, showNoteMessageFrom } from "./messages.ts";
import { EVERY_FORM_KEY, watchFields } from "./page/field-watcher.ts";
import { HELD_EVENT } from "./page/guard.ts";
import { showPageNote } from "./page/page-note.ts";

/**
 * Fewest milliseconds between two values sent for one field. The first keystroke is sent at once,
 * so the network rules (and the pause on session recorders) are in place as typing starts; later
 * ones at most this often, and the last one always.
 */
const SEND_EVERY_MILLISECONDS = 120;

/** Send a message to the service worker, ignoring a worker that is restarting. */
function send(message: ContentMessage): void {
  chrome.runtime.sendMessage(message).catch(() => undefined);
}

/** A field's sending: when its value was last sent, and a value waiting to be sent. */
interface FieldSending {
  lastSentAt: number;
  waiting: { readonly formKey: string; readonly timer: number } | null;
}

async function start(): Promise<void> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const settings = settingsFrom(stored[SETTINGS_KEY]);
  const isPaused =
    !settings.isOn || settings.pausedSites.some((site) => isInSite(location.hostname, site));
  send({ type: "page-start", isPaused });
  if (isPaused) {
    return;
  }

  const sendings = new Map<string, FieldSending>();
  watchFields(window, {
    typed: (fieldKey, formKey, kind, value, isSettled) => {
      const sending = sendings.get(fieldKey) ?? { lastSentAt: 0, waiting: null };
      sendings.set(fieldKey, sending);
      if (sending.waiting !== null) {
        window.clearTimeout(sending.waiting.timer);
        sending.waiting = null;
      }
      const sendNow = (): void => {
        sending.waiting = null;
        sending.lastSentAt = Date.now();
        send({ type: "typed", fieldKey, formKey, kind, value });
      };
      const wait = sending.lastSentAt + SEND_EVERY_MILLISECONDS - Date.now();
      if (wait <= 0 || isSettled) {
        sendNow();
      } else {
        sending.waiting = { formKey, timer: window.setTimeout(sendNow, wait) };
      }
    },
    submitted: (formKey) => {
      for (const sending of sendings.values()) {
        if (
          sending.waiting !== null &&
          (formKey === EVERY_FORM_KEY || sending.waiting.formKey === formKey)
        ) {
          window.clearTimeout(sending.waiting.timer);
          sending.waiting = null;
        }
      }
      send({ type: "released", formKey });
    },
  });

  document.addEventListener(HELD_EVENT, (event) => {
    if (!(event instanceof CustomEvent) || typeof event.detail !== "string") {
      return;
    }
    let report: unknown;
    try {
      report = JSON.parse(event.detail);
    } catch {
      return;
    }
    const held = heldMessageFrom(report);
    if (held !== null) {
      send(held);
    }
  });

  if (window === window.top) {
    chrome.runtime.onMessage.addListener((raw) => {
      const note = showNoteMessageFrom(raw);
      if (note !== null) {
        showPageNote(document, pageNoteWords(note.kind, note.company));
      }
      return false;
    });
  }
}

void start();
