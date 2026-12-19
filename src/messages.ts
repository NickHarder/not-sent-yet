/**
 * The messages the content script and the service worker exchange, and how a message that
 * arrived is checked before it is trusted. Typed values travel only inside this browser, from a
 * tab's content script to the service worker, which turns them into network rules.
 */
import type { DetailKind, DisguiseHow } from "./core/disguises.ts";

/** Every kind of detail, for checking messages. */
const DETAIL_KINDS = new Set<string>(["email", "phone", "password", "name", "text"]);

/** Every disguise, for checking messages. */
const HOWS = new Set<string>(["as typed", "encoded", "hashed"]);

/** A page (or frame) started; its earlier values and rules are gone. */
export interface PageStartMessage {
  readonly type: "page-start";
  readonly isPaused: boolean;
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

/** The page guard held a send. */
export interface HeldMessage {
  readonly type: "held";
  readonly kind: DetailKind;
  readonly how: DisguiseHow;
  readonly company: string;
  readonly site: string;
}

/** Anything the content script sends. */
export type ContentMessage = PageStartMessage | TypedMessage | ReleasedMessage | HeldMessage;

/** The service worker asks the top frame to show its note. */
export interface ShowNoteMessage {
  readonly type: "show-note";
  readonly kind: DetailKind | "typing";
  readonly company: string;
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
    case "page-start":
      return typeof message.isPaused === "boolean"
        ? { type: "page-start", isPaused: message.isPaused }
        : null;
    case "typed": {
      const fieldKey = shortString(message.fieldKey, 40);
      const formKey = shortString(message.formKey, 40);
      const value = shortString(message.value, 4000);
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
    default:
      return null;
  }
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
  return { type: "held", kind: kind as DetailKind, how: how as DisguiseHow, company, site };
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
