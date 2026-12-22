/**
 * The messages the content script and the service worker exchange, and how a message that
 * arrived is checked before it is trusted. Typed values travel only inside this browser, from a
 * tab's content script to the service worker, which turns them into network rules.
 */
import type { DetailKind, DisguiseHow } from "./core/disguises.ts";
import { HIDDEN_DETAILS, type HiddenDetail } from "./core/hidden-fields.ts";
import { MOST_CHARACTERS_SEARCHED } from "./core/typed-memory.ts";

/** Every kind of detail, for checking messages. */
const DETAIL_KINDS = new Set<string>(["email", "phone", "password", "name", "text"]);

/** Every disguise, for checking messages. */
const HOWS = new Set<string>(["as typed", "encoded", "hashed"]);

/** Longest typed value sent; a longer one is cut, which still recognises it. */
export const LONGEST_VALUE = 300;

/** The page is opened or left while paused or switched off, or resumed; from the top frame. */
export interface ActiveMessage {
  readonly type: "active";
  readonly isActive: boolean;
}

/** A field's value after the person typed. */
export interface TypedMessage {
  readonly type: "typed";
  readonly fieldKey: string;
  readonly formKey: string;
  readonly kind: DetailKind;
  readonly value: string;
}

/** A form was sent; `*` releases every form in the frame. */
export interface ReleasedMessage {
  readonly type: "released";
  readonly formKey: string;
}

/** The page guard held some sends of one kind to one company. */
export interface HeldMessage {
  readonly type: "held";
  readonly kind: DetailKind;
  readonly how: DisguiseHow;
  readonly company: string;
  readonly site: string;
  readonly count: number;
}

/** The page went away, after something was typed or held on it; from the top frame. */
export interface GoneMessage {
  readonly type: "gone";
}

/** Typing was passed to a worker: pause uploads to trackers from this host before it goes on. */
export interface PauseWorkersMessage {
  readonly type: "pause-workers";
  readonly host: string;
}

/** A frame asks whether what it is about to send a tracker was typed in another frame of the tab. */
export interface AskMessage {
  readonly type: "ask";
  readonly text: string;
  readonly company: string;
  readonly site: string;
}

/** The answer to a frame that asked. */
export interface AskAnswer {
  /** Whether anything unsent is typed in the tab; if not, there is no need to ask again. */
  readonly isTyping: boolean;
  readonly isHeld: boolean;
}

/** The service worker passes a question on to a frame where something is typed. */
export interface CheckMessage {
  readonly type: "check";
  readonly text: string;
}

/** The service worker tells a tab's frames that typing has begun in one of them. */
export const TYPING_BEGAN = { type: "typing-began" } as const;

/** What the fields a frame holds empty now held: autofill had filled them, and they can't be seen. */
export interface HiddenFieldsMessage {
  readonly type: "hidden-fields";
  readonly details: readonly HiddenDetail[];
  /** What a form can't be sent without, when it just said so. */
  readonly needed: HiddenDetail | null;
}

/** The person wants the hidden fields filled in again; to every frame of the tab. */
export const PUT_BACK = { type: "put-back" } as const;

/** The service worker asks the top frame to say that hidden fields were emptied. */
export interface ShowHiddenNoteMessage {
  readonly type: "show-hidden-note";
  readonly details: readonly HiddenDetail[];
  readonly isNeeded: boolean;
}

/** Anything the content script sends. */
export type ContentMessage =
  | ActiveMessage
  | TypedMessage
  | ReleasedMessage
  | HeldMessage
  | GoneMessage
  | PauseWorkersMessage
  | AskMessage
  | HiddenFieldsMessage
  | typeof PUT_BACK;

/** The service worker asks the top frame to show its note. */
export interface ShowNoteMessage {
  readonly type: "show-note";
  readonly kind: DetailKind | "typing";
  readonly company: string;
}

/** The popup asks the top frame how it stands. */
export const STATUS_REQUEST = { type: "status" } as const;

/** The top frame's answer; no answer means Not Sent Yet isn't running there. */
export interface PageStatus {
  /** When the page started, in milliseconds since 1970. */
  readonly startedAt: number;
  /** Whether the page has to be reloaded for typing to be held. */
  readonly needsReload: boolean;
}

/** Whether a message is the popup asking for the page's status. */
export function isStatusRequest(raw: unknown): boolean {
  return (raw as { type?: unknown } | null)?.type === STATUS_REQUEST.type;
}

/** A string no longer than a limit, or null. */
function shortString(value: unknown, longest: number): string | null {
  return typeof value === "string" && value.length <= longest ? value : null;
}

/** Check a message from a content script; null when it is not one. */
export function contentMessageFrom(raw: unknown): ContentMessage | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const message = raw as Record<string, unknown>;
  switch (message.type) {
    case "active":
      return typeof message.isActive === "boolean"
        ? { type: "active", isActive: message.isActive }
        : null;
    case "gone":
      return { type: "gone" };
    case "typed": {
      const fieldKey = shortString(message.fieldKey, 40);
      const formKey = shortString(message.formKey, 40);
      const value = shortString(message.value, LONGEST_VALUE);
      const kind = shortString(message.kind, 20);
      if (fieldKey === null || formKey === null || value === null || kind === null) {
        return null;
      }
      return DETAIL_KINDS.has(kind)
        ? { type: "typed", fieldKey, formKey, kind: kind as DetailKind, value }
        : null;
    }
    case "released": {
      const formKey = shortString(message.formKey, 40);
      return formKey === null ? null : { type: "released", formKey };
    }
    case "held":
      return heldMessageFrom(message);
    case "put-back":
      return PUT_BACK;
    case "hidden-fields":
      return {
        type: "hidden-fields",
        details: hiddenDetailsFrom(message.details),
        needed: hiddenDetailsFrom([message.needed])[0] ?? null,
      };
    case "pause-workers": {
      const host = shortString(message.host, 255);
      return host === null ? null : { type: "pause-workers", host };
    }
    case "ask": {
      const text = shortString(message.text, MOST_CHARACTERS_SEARCHED);
      const company = shortString(message.company, 80);
      const site = shortString(message.site, 255);
      return text === null || company === null || site === null
        ? null
        : { type: "ask", text, company, site };
    }
    default:
      return null;
  }
}

/** The known words in a list of what hidden fields held. */
function hiddenDetailsFrom(raw: unknown): HiddenDetail[] {
  return Array.isArray(raw) ? HIDDEN_DETAILS.filter((detail) => raw.includes(detail)) : [];
}

/** Whether a message asks for the hidden fields to be filled in again. */
export function isPutBack(raw: unknown): boolean {
  return (raw as { type?: unknown } | null)?.type === PUT_BACK.type;
}

/** Check a message to the top frame about hidden fields; null when it is not one. */
export function showHiddenNoteMessageFrom(raw: unknown): ShowHiddenNoteMessage | null {
  const message = raw as { type?: unknown; details?: unknown; isNeeded?: unknown } | null;
  const details = hiddenDetailsFrom(message?.details);
  return message?.type === "show-hidden-note" && details.length > 0
    ? { type: "show-hidden-note", details, isNeeded: message.isNeeded === true }
    : null;
}

/** The text to check for typing, or null when a message is not that question. */
export function checkTextFrom(raw: unknown): string | null {
  const message = raw as { type?: unknown; text?: unknown } | null;
  return message?.type === "check" ? shortString(message.text, MOST_CHARACTERS_SEARCHED) : null;
}

/** Whether a message says that typing has begun in a frame of the tab. */
export function isTypingBegan(raw: unknown): boolean {
  return (raw as { type?: unknown } | null)?.type === TYPING_BEGAN.type;
}

/** Check a hold report, from the page guard or a content script; null when malformed. */
export function heldMessageFrom(raw: unknown): HeldMessage | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const report = raw as Record<string, unknown>;
  const kind = shortString(report.kind, 20);
  const how = shortString(report.how, 20);
  const company = shortString(report.company, 80);
  const site = shortString(report.site, 255);
  if (kind === null || how === null || company === null || site === null) {
    return null;
  }
  if (!DETAIL_KINDS.has(kind) || !HOWS.has(how) || company === "") {
    return null;
  }
  const count =
    Number.isSafeInteger(report.count) && Number(report.count) > 0 ? Number(report.count) : 1;
  return { type: "held", kind: kind as DetailKind, how: how as DisguiseHow, company, site, count };
}

/** Check a message to the top frame; null when it is not one. */
export function showNoteMessageFrom(raw: unknown): ShowNoteMessage | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const message = raw as Record<string, unknown>;
  const company = shortString(message.company, 80);
  const kind = shortString(message.kind, 20);
  if (message.type !== "show-note" || company === null || kind === null) {
    return null;
  }
  if (!DETAIL_KINDS.has(kind) && kind !== "typing") {
    return null;
  }
  return { type: "show-note", kind: kind as DetailKind | "typing", company };
}
