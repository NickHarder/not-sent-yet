/**
 * Watch a page's form fields for what the person types, and for the moment they send it. Only
 * trusted events send: a real click on a submit control, Enter in a field, a submit. (A page can ask
 * for a submit itself with `requestSubmit`; it could as well pass the typing on from its own server,
 * so the guard is against the page's trackers, not the page.) An email address, phone number or password also counts as typed
 * when a script filled it in, as password managers do. Fields in open shadow roots are found
 * through the event's composed path.
 *
 * Both the page guard (in the page's own world) and the content script (in the extension's) use
 * it, each with its own memory. The page guard runs before any site script, so it keeps the
 * browser's own `value` getters and `closest` here in case a page replaces them later.
 */
import { type DetailKind, looksLikeEmail } from "../core/disguises.ts";
import { kindOfField, sendingReachOf } from "../core/form-rules.ts";

/** What the watcher reports. */
export interface FieldWatcherListener {
  /** A field's value changed, by typing or a fill. */
  typed(fieldKey: string, formKey: string, kind: DetailKind, value: string): void;
  /** A field was left as it is, so its last value should be acted on at once. */
  settled?(fieldKey: string): void;
  /** A button that sends a form is being pressed; the click that sends it follows. */
  pressed?(formKey: string): void;
  /** A form was sent; `formKey` is `*` when the control sends every form in the frame. */
  submitted(formKey: string): void;
}

/** The form key for fields that sit in no `<form>`. */
export const NO_FORM_KEY = "page";

/** The form key that releases every form on the page. */
export const EVERY_FORM_KEY = "*";

/** The browser's own getters and methods, kept before any site script can replace them. */
const inputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.get;
const textAreaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.get;
const inputLabels = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "labels")?.get;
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

/** Most characters of a label that are read. */
const MOST_LABEL_CHARACTERS = 200;

/** An element's text, up to a length worth reading. */
function textOf(element: Element): string {
  return String(nodeTextContent?.call(element) ?? "").slice(0, MOST_LABEL_CHARACTERS);
}

/** An input's label words: the labels that wrap it or point at it, and its aria-label. */
function labelWordsOf(field: HTMLInputElement): string {
  const labels = (inputLabels?.call(field) as NodeListOf<HTMLLabelElement> | null) ?? [];
  return [attributeOf(field, "aria-label"), ...Array.from(labels, textOf)].join(" ");
}

/** The kind of detail a field holds by its looks, or null when it isn't watched. */
function kindByLooks(field: HTMLInputElement | HTMLTextAreaElement): DetailKind | null {
  if (field instanceof HTMLTextAreaElement) {
    return "text";
  }
  return kindOfField({
    tagName: "input",
    type: attributeOf(field, "type") || "text",
    autocomplete: attributeOf(field, "autocomplete"),
    words: [
      attributeOf(field, "name"),
      attributeOf(field, "id"),
      attributeOf(field, "placeholder"),
      labelWordsOf(field),
    ].join(" "),
  });
}

/** A text field's current value through the browser's own getter. */
function fieldValueOf(field: HTMLInputElement | HTMLTextAreaElement): string {
  const getter = field instanceof HTMLTextAreaElement ? textAreaValue : inputValue;
  return String(getter?.call(field) ?? "");
}

/** The kinds of detail that count when a script filled them in, as a password manager does. */
const FILLED_KINDS: ReadonlySet<DetailKind> = new Set(["email", "phone", "password"]);

/** Most elements inside a plain element that acts as a button; more is a part of the page. */
const MOST_CHILDREN_OF_A_BUTTON = 3;

/** How long after Enter a chat box is checked for having been sent, in milliseconds. */
const CHAT_SENT_AFTER_MILLISECONDS = 60;

/** Start watching a document. Keys are stable for an element for as long as the page lives. */
export function watchFields(target: Window, listener: FieldWatcherListener): void {
  const keys = new WeakMap<object, string>();
  const lastValues = new WeakMap<Element, string>();
  const passwordFields = new WeakSet<Element>();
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

  /** The kind a field holds; once a password, always one, so showing it doesn't change it. */
  const kindOf = (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    if (passwordFields.has(field)) {
      return "password";
    }
    const kind = kindByLooks(field);
    if (kind === "password") {
      passwordFields.add(field);
    }
    return kind === "text" && looksLikeEmail(value) ? "email" : kind;
  };

  /** Record a field's value after typing or a fill. */
  const onValueChanged = (event: Event): void => {
    const field = originOf(event);
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
      return;
    }
    const value = fieldValueOf(field);
    if (lastValues.get(field) === value) {
      // Leaving a field fires "change" for a value already seen, maybe after it was sent.
      if (event.type === "change") {
        listener.settled?.(keyOf(field));
      }
      return;
    }
    const kind = kindOf(field, value);
    if (kind === null || !(isTrusted(event) || FILLED_KINDS.has(kind))) {
      return;
    }
    lastValues.set(field, value);
    listener.typed(keyOf(field), formKeyOf(field), kind, value);
    if (event.type === "change") {
      listener.settled?.(keyOf(field));
    }
  };

  /** The form key a real press on a control sends, or null when it sends nothing. */
  const sentBy = (event: Event): string | null => {
    const origin = isTrusted(event) ? originOf(event) : null;
    if (origin === null) {
      return null;
    }
    const control = elementClosest.call(origin, "button, input, a, [role='button']") ?? origin;
    if (control === origin && origin.childElementCount > MOST_CHILDREN_OF_A_BUTTON) {
      return null;
    }
    const isInput = control instanceof HTMLInputElement;
    const form =
      isInput || control instanceof HTMLButtonElement
        ? control.form
        : elementClosest.call(control, "form");
    const reach = sendingReachOf({
      tagName: control.tagName,
      type: attributeOf(control, "type"),
      role: attributeOf(control, "role"),
      words: [
        isInput ? fieldValueOf(control) : textOf(control),
        attributeOf(control, "aria-label"),
        attributeOf(control, "title"),
      ].join(" "),
      isInForm: form !== null,
    });
    if (reach === "nothing") {
      return null;
    }
    if (reach === "every-form") {
      return EVERY_FORM_KEY;
    }
    return form === null ? NO_FORM_KEY : keyOf(form);
  };

  const onPointerDown = (event: Event): void => {
    const formKey = listener.pressed === undefined ? null : sentBy(event);
    if (formKey !== null) {
      listener.pressed?.(formKey);
    }
  };

  const onClick = (event: Event): void => {
    const formKey = sentBy(event);
    if (formKey !== null) {
      listener.submitted(formKey);
    }
  };

  /**
   * Release a field's form on Enter in a one-line field, in a chat box that Enter empties, or on
   * Enter or Space on a made-up button, which gets no click of its own.
   */
  const onKeyDown = (event: Event): void => {
    if (!(event instanceof KeyboardEvent) || event.isComposing) {
      return;
    }
    const isTextField = (element: Element | null): boolean =>
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
    if (!isTextField(originOf(event)) && (event.key === "Enter" || event.key === " ")) {
      onClick(event);
      return;
    }
    if (event.key !== "Enter") {
      return;
    }
    const field = isTrusted(event) ? originOf(event) : null;
    if (field instanceof HTMLInputElement) {
      listener.submitted(formKeyOf(field));
    } else if (field instanceof HTMLTextAreaElement && !event.shiftKey) {
      const hadTyping = fieldValueOf(field) !== "";
      setTimeout(() => {
        if (hadTyping && fieldValueOf(field) === "") {
          listener.submitted(formKeyOf(field));
        }
      }, CHAT_SENT_AFTER_MILLISECONDS);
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
  addListener.call(target, "pointerdown", onPointerDown, { capture: true, passive: true });
  addListener.call(target, "click", onClick, true);
  addListener.call(target, "keydown", onKeyDown, true);
  addListener.call(target, "submit", onSubmit, true);
}
