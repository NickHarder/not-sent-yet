/**
 * Watch a page's form fields for what the person types, and for the moment they send it. Only
 * trusted events count, which a page's own scripts cannot fake: keystrokes, autofill, a real
 * click on a submit control, Enter in a field, a real submit. Fields in open shadow roots are
 * found through the event's composed path.
 *
 * Both the page guard (in the page's own world) and the content script (in the extension's) use
 * it, each with its own memory. The page guard runs before any site script, so it keeps the
 * browser's own `value` getters and `closest` here in case a page replaces them later.
 */
import type { DetailKind } from "../core/disguises.ts";
import { isSubmitControl, kindOfField, looksLikeEmail } from "../core/form-rules.ts";

/** What the watcher reports. */
export interface FieldWatcherListener {
  /**
   * A field's value changed by the person's own typing or autofill; `isSettled` when the field
   * was left or autofilled (a `change` event), so the value should be acted on at once.
   */
  typed(
    fieldKey: string,
    formKey: string,
    kind: DetailKind,
    value: string,
    isSettled: boolean,
  ): void;
  /** A form was sent; `formKey` is `*` when the control sat outside any form. */
  submitted(formKey: string): void;
}

/** The form key for fields that sit in no `<form>`. */
export const NO_FORM_KEY = "page";

/** The form key that releases every form on the page. */
export const EVERY_FORM_KEY = "*";

/** The browser's own getters and methods, kept before any site script can replace them. */
const inputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.get;
const textAreaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.get;
const elementClosest = Element.prototype.closest;
const elementGetAttribute = Element.prototype.getAttribute;
const nodeTextContent = Object.getOwnPropertyDescriptor(Node.prototype, "textContent")?.get;
const addListener = EventTarget.prototype.addEventListener;
const eventComposedPath = Event.prototype.composedPath;
const eventIsTrusted = Object.getOwnPropertyDescriptor(Event.prototype, "isTrusted")?.get;

/** Whether an event came from the person, not a script. */
function isTrusted(event: Event): boolean {
  return eventIsTrusted !== undefined ? eventIsTrusted.call(event) === true : event.isTrusted;
}

/** The element an event really started on, inside open shadow roots too. */
function originOf(event: Event): Element | null {
  const first = eventComposedPath.call(event)[0];
  return first instanceof Element ? first : null;
}

/** An attribute's value, or an empty string. */
function attributeOf(element: Element, name: string): string {
  return elementGetAttribute.call(element, name) ?? "";
}

/** A field's or control's label words: the label it is wrapped in or points at. */
function labelWordsOf(element: Element): string {
  const wrapping = elementClosest.call(element, "label");
  const words = [attributeOf(element, "aria-label")];
  if (wrapping !== null) {
    words.push(nodeTextContent?.call(wrapping) ?? "");
  }
  return words.join(" ");
}

/** A text field's current value through the browser's own getter. */
function fieldValueOf(field: HTMLInputElement | HTMLTextAreaElement): string {
  const getter = field instanceof HTMLTextAreaElement ? textAreaValue : inputValue;
  return String(getter?.call(field) ?? "");
}

/** Start watching a document. Keys are stable for an element for as long as the page lives. */
export function watchFields(target: Window, listener: FieldWatcherListener): void {
  const keys = new WeakMap<object, string>();
  let nextKey = 1;

  /** A key for an element, made on first sight. */
  const keyOf = (element: object): string => {
    let key = keys.get(element);
    if (key === undefined) {
      key = String(nextKey);
      nextKey += 1;
      keys.set(element, key);
    }
    return key;
  };

  /** The key of the form an element sits in, or the no-form key. */
  const formKeyOf = (element: Element): string => {
    const form = elementClosest.call(element, "form");
    return form === null ? NO_FORM_KEY : keyOf(form);
  };

  /** Record a field's value after typing or autofill. */
  const onValueChanged = (event: Event): void => {
    if (!isTrusted(event)) {
      return;
    }
    const field = originOf(event);
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
      return;
    }
    let kind = kindOfField({
      tagName: field.tagName,
      type: field instanceof HTMLInputElement ? attributeOf(field, "type") || "text" : "",
      autocomplete: attributeOf(field, "autocomplete"),
      words: [
        attributeOf(field, "name"),
        attributeOf(field, "id"),
        attributeOf(field, "placeholder"),
        labelWordsOf(field),
      ].join(" "),
    });
    if (kind === null) {
      return;
    }
    const value = fieldValueOf(field);
    if (kind === "text" && looksLikeEmail(value)) {
      kind = "email";
    }
    listener.typed(keyOf(field), formKeyOf(field), kind, value, event.type === "change");
  };

  /** Release a form when a real click lands on a control that sends it. */
  const onClick = (event: Event): void => {
    if (!isTrusted(event)) {
      return;
    }
    const origin = originOf(event);
    const control =
      origin === null ? null : elementClosest.call(origin, "button, input, [role='button']");
    if (control === null) {
      return;
    }
    const form = elementClosest.call(control, "form");
    const isSending = isSubmitControl({
      tagName: control.tagName,
      type: attributeOf(control, "type"),
      role: attributeOf(control, "role"),
      words: [
        nodeTextContent?.call(control) ?? "",
        control instanceof HTMLInputElement ? fieldValueOf(control) : "",
        attributeOf(control, "aria-label"),
        attributeOf(control, "title"),
      ].join(" "),
      isInForm: form !== null,
    });
    if (isSending) {
      listener.submitted(form === null ? EVERY_FORM_KEY : keyOf(form));
    }
  };

  /** Release a field's form on Enter in a one-line field. */
  const onKeyDown = (event: Event): void => {
    if (!isTrusted(event) || !(event instanceof KeyboardEvent) || event.key !== "Enter") {
      return;
    }
    if (event.isComposing) {
      return;
    }
    const field = originOf(event);
    if (field instanceof HTMLInputElement) {
      listener.submitted(formKeyOf(field));
    }
  };

  /** Release a form on a real submit. */
  const onSubmit = (event: Event): void => {
    const form = originOf(event);
    if (isTrusted(event) && form instanceof HTMLFormElement) {
      listener.submitted(keyOf(form));
    }
  };

  addListener.call(target, "input", onValueChanged, true);
  addListener.call(target, "change", onValueChanged, true);
  addListener.call(target, "click", onClick, true);
  addListener.call(target, "keydown", onKeyDown, true);
  addListener.call(target, "submit", onSubmit, true);
}
