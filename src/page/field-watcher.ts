/**
 * Watch a page's form fields for what the person types, and for the moment they send it. Only
 * trusted events send: a real click on a submit control, Enter in a field, a submit. (A page can ask
 * for a submit itself with `requestSubmit`; it could as well pass the typing on from its own server,
 * so the guard is against the page's trackers, not the page.) An email address, phone number or password also counts as typed
 * when a script filled it in, as password managers do. Rich text editors count too, unless they
 * already held a text. Fields in open shadow roots are found through the event's composed path, and
 * those in closed ones through the root, which each world gets in its own way.
 *
 * Both the page guard (in the page's own world) and the content script (in the extension's) use
 * it, each with its own memory. The page guard runs before any site script, so it keeps the
 * browser's own `value` getters and `closest` here in case a page replaces them later.
 */
import { type DetailKind, looksLikeEmail } from "../core/disguises.ts";
import { type FieldDescription, kindOfField, sendingReachOf } from "../core/form-rules.ts";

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
  /** The closed shadow root of an element, or null when it has none. */
  closedRootOf(element: Element): ShadowRoot | null;
}

/** The form key for fields that sit in no `<form>`. */
export const NO_FORM_KEY = "page";

/** The form key that releases every form on the page. */
export const EVERY_FORM_KEY = "*";

/** The browser's own getters and methods, kept before any site script can replace them. */
const inputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.get;
const textAreaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.get;
const inputLabels = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "labels")?.get;
const textAreaLabels = Object.getOwnPropertyDescriptor(
  HTMLTextAreaElement.prototype,
  "labels",
)?.get;
const elementClosest = Element.prototype.closest;
const elementGetAttribute = Element.prototype.getAttribute;
const nodeTextContent = Object.getOwnPropertyDescriptor(Node.prototype, "textContent")?.get;
const isEditable = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "isContentEditable")?.get;
const rootActiveElement = Object.getOwnPropertyDescriptor(
  ShadowRoot.prototype,
  "activeElement",
)?.get;
const rootElementFromPoint = ShadowRoot.prototype.elementFromPoint;
const addListener = EventTarget.prototype.addEventListener;
const eventComposedPath = Event.prototype.composedPath;
const eventIsTrusted = Object.getOwnPropertyDescriptor(Event.prototype, "isTrusted")?.get;

/** Whether an event came from the person or the browser, not a script. */
export function isTrusted(event: Event): boolean {
  return eventIsTrusted !== undefined ? eventIsTrusted.call(event) === true : event.isTrusted;
}

/** The element inside a closed shadow root that an event started on: the one clicked, or in use. */
function insideRoot(root: ShadowRoot, event: Event): Element | null {
  const pointed =
    event instanceof MouseEvent
      ? rootElementFromPoint.call(root, event.clientX, event.clientY)
      : null;
  const isInside = pointed !== null && pointed.getRootNode() === root;
  return isInside ? pointed : ((rootActiveElement?.call(root) as Element | null) ?? null);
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

/** Whether an element is a rich text editor. */
function isEditor(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && isEditable?.call(element) === true;
}

/** Most characters in an editor when it is first typed in; more is a text that was there before. */
const MOST_IN_A_NEW_EDITOR = 200;

/** Something the person types in. */
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

/** An input's label words: the labels that wrap it or point at it, and its aria-label. */
function labelWordsOf(field: HTMLInputElement | HTMLTextAreaElement): string {
  const getter = field instanceof HTMLTextAreaElement ? textAreaLabels : inputLabels;
  const labels = (getter?.call(field) as NodeListOf<HTMLLabelElement> | null) ?? [];
  return [attributeOf(field, "aria-label"), ...Array.from(labels, textOf)].join(" ");
}

/** What the rules need to know about a field. */
export function describeField(field: HTMLInputElement | HTMLTextAreaElement): FieldDescription {
  return {
    tagName: field instanceof HTMLTextAreaElement ? "textarea" : "input",
    type: attributeOf(field, "type") || "text",
    autocomplete: attributeOf(field, "autocomplete"),
    words: [
      attributeOf(field, "name"),
      attributeOf(field, "id"),
      attributeOf(field, "placeholder"),
      labelWordsOf(field),
    ].join(" "),
  };
}

/** The kind of detail a field holds by its looks, or null when it isn't watched. */
function kindByLooks(field: Field): DetailKind | null {
  if (!(field instanceof HTMLInputElement)) {
    return "text";
  }
  return kindOfField(describeField(field));
}

/** A text field's current value through the browser's own getter. */
function fieldValueOf(field: Field): string {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
    // Editors keep an empty line open with characters that take no room.
    return String(nodeTextContent?.call(field) ?? "")
      .replace(/[\u200b\ufeff]/g, "")
      .trim();
  }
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
  const olderEditors = new WeakSet<Element>();
  let nextKey = 1;

  /** The element an event really started on, inside shadow roots too. */
  const originOf = (event: Event): Element | null => {
    const first = eventComposedPath.call(event)[0];
    let origin = first instanceof Element ? first : null;
    while (origin !== null) {
      const root = listener.closedRootOf(origin);
      const inside = root?.mode === "closed" ? insideRoot(root, event) : null;
      if (inside === null) {
        break;
      }
      origin = inside;
    }
    return origin;
  };

  /** The field an element is, or null: an editor that held a text before isn't one. */
  const fieldAt = (element: Element | null): Field | null => {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return element;
    }
    if (!isEditor(element) || olderEditors.has(element)) {
      return null;
    }
    if (!lastValues.has(element) && fieldValueOf(element).length > MOST_IN_A_NEW_EDITOR) {
      olderEditors.add(element);
      return null;
    }
    return element;
  };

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
  const kindOf = (field: Field, value: string) => {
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
    const field = fieldAt(originOf(event));
    if (field === null) {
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
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    const origin = originOf(event);
    const isField = origin instanceof HTMLInputElement || origin instanceof HTMLTextAreaElement;
    if (!isField && !isEditor(origin)) {
      onClick(event);
      return;
    }
    const field = event.key === "Enter" && isTrusted(event) ? fieldAt(origin) : null;
    if (field instanceof HTMLInputElement) {
      listener.submitted(formKeyOf(field));
    } else if (field !== null && !event.shiftKey) {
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
