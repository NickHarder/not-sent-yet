/**
 * The rules about forms that the page guard and the field watcher share: which fields hold
 * details worth keeping, what kind each is, and which controls count as pressing Submit.
 * They take plain descriptions of elements, so they are tested without a page.
 */
import type { DetailKind } from "./disguises.ts";

/** What the rules need to know about a text field. */
export interface FieldDescription {
  readonly tagName: string;
  readonly type: string;
  readonly autocomplete: string;
  /** The field's name, id, placeholder and label words, joined. */
  readonly words: string;
}

/** Input types whose typing is watched; checkboxes, dates, numbers and the like hold no prose. */
const WATCHED_INPUT_TYPES = new Set(["text", "email", "tel", "password", "search", "url", ""]);

/** Words that mark a field as an email address. */
const EMAIL_WORDS = /e-?mail/i;

/** Words that mark a field as a phone number. */
const PHONE_WORDS = /phone|mobile|\btel\b|cell/i;

/** Words that mark a field as a person's name, and not a user name or a company. */
const NAME_WORDS = /(^|[^a-z])(first|last|full|given|family|sur)?_?-? ?name/i;

/** Words that a name-like field carries when it is not a person's name. */
const NOT_A_PERSON =
  /user|company|business|organi[sz]ation|card|street|city|file|domain|display|nick/i;

/** The kind of detail a field holds, or null when its typing is not watched. */
export function kindOfField(field: FieldDescription): DetailKind | null {
  const tagName = field.tagName.toLowerCase();
  const type = field.type.toLowerCase();
  if (tagName === "textarea") {
    return "text";
  }
  if (tagName !== "input" || !WATCHED_INPUT_TYPES.has(type)) {
    return null;
  }
  const autocomplete = field.autocomplete.toLowerCase();
  if (type === "password" || /password/.test(autocomplete)) {
    return "password";
  }
  if (type === "email" || /email/.test(autocomplete) || EMAIL_WORDS.test(field.words)) {
    return "email";
  }
  if (type === "tel" || /\btel/.test(autocomplete) || PHONE_WORDS.test(field.words)) {
    return "phone";
  }
  if (
    /(^|\s)(name|given-name|family-name|additional-name)(\s|$)/.test(autocomplete) ||
    (NAME_WORDS.test(field.words) && !NOT_A_PERSON.test(field.words))
  ) {
    return "name";
  }
  return "text";
}

/** A typed value that looks like an email address, whatever its field says. */
export function looksLikeEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(value.trim());
}

/** What the rules need to know about a clicked control. */
export interface ControlDescription {
  readonly tagName: string;
  /** The `type` attribute as written, empty when absent. */
  readonly type: string;
  readonly role: string;
  /** The control's visible words, its value, and its aria-label, joined. */
  readonly words: string;
  /** Whether the control sits inside a `<form>`. */
  readonly isInForm: boolean;
}

/** Words on a button that send what was typed. */
const SENDING_WORDS =
  /\b(submit|send|sign ?(in|up|on)|log ?in|continue|next|subscribe|join|register|create( an)? account|save|confirm|apply|place (my )?order|pay|check ?out|get started|start|search|go|ok|done|verify|request|download|book|reserve|post|reply|comment)\b/i;

/** Words on a button that only change the form's view: showing a password, clearing, closing. */
const VIEW_WORDS = /\b(show|hide|toggle|clear|cancel|close|back|remove|delete|edit)\b/i;

/** Whether pressing a control sends the form it belongs to. */
export function isSubmitControl(control: ControlDescription): boolean {
  const tagName = control.tagName.toLowerCase();
  const type = control.type.toLowerCase();
  if (tagName === "input") {
    return (
      type === "submit" ||
      type === "image" ||
      (type === "button" && SENDING_WORDS.test(control.words))
    );
  }
  const isButtonLike = tagName === "button" || control.role.toLowerCase() === "button";
  if (!isButtonLike) {
    return false;
  }
  if (
    VIEW_WORDS.test(control.words) &&
    !SENDING_WORDS.test(control.words.replace(VIEW_WORDS, ""))
  ) {
    return false;
  }
  if (tagName === "button" && control.isInForm && (type === "" || type === "submit")) {
    return true;
  }
  return SENDING_WORDS.test(control.words);
}
