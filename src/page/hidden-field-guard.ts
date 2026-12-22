/**
 * Empties a field that Chrome's autofill filled in and the person can't see, before the page's
 * scripts hear of it, and keeps what was in it in memory: if the page shows the field, as a next
 * step does, or the person asks, it is put back. Runs in the extension's own world, where the page
 * can't change what a field or a style says.
 */
import { HIDDEN_DETAILS, type HiddenDetail, hiddenDetailOf } from "../core/hidden-fields.ts";
import { canBeSeen } from "./field-visibility.ts";
import { describeField, isTrusted } from "./field-watcher.ts";

/** A field that can be filled and emptied. */
type FilledField = HTMLInputElement | HTMLTextAreaElement;

/** What was in a field that was emptied. */
interface Emptied {
  readonly value: string;
  readonly detail: HiddenDetail;
  /** Whether it could be seen the last time it was looked at. */
  wasSeen: boolean;
}

/** How often emptied fields are looked at again, in milliseconds. */
const LOOK_EVERY_MILLISECONDS = 300;

/** What the guard tells the content script. */
export interface HiddenFieldListener {
  /** Whether hidden fields are emptied on this page now. */
  isActive(): boolean;
  /** What the fields that are emptied now held; none once all are back. */
  changed(details: readonly HiddenDetail[]): void;
  /** The form can't be sent while this field is empty. */
  needed(detail: HiddenDetail): void;
}

/** The guard for one frame. */
export class HiddenFieldGuard {
  readonly #emptied = new Map<FilledField, Emptied>();
  readonly #listener: HiddenFieldListener;
  readonly #needed = new WeakSet<FilledField>();
  #timer: number | null = null;
  /** Once the person has put fields back, this page may fill what it likes. */
  #isDone = false;

  constructor(target: Window, listener: HiddenFieldListener) {
    this.#listener = listener;
    target.addEventListener("input", (event) => this.#onInput(event), true);
    target.addEventListener("autofill", (event) => this.#onAutofill(event), true);
    target.addEventListener("invalid", (event) => this.#onInvalid(event), true);
  }

  /** What a field that is being filled in holds, when the person can't see it; else null. */
  #hiddenDetailIn(field: unknown): HiddenDetail | null {
    if (
      this.#isDone ||
      !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) ||
      !this.#listener.isActive()
    ) {
      return null;
    }
    const root = field.getRootNode() as Document | ShadowRoot;
    // The one the person started the filling from.
    if (root.activeElement === field) {
      return null;
    }
    const isBesidePassword = (field.form ?? root).querySelector("input[type='password']") !== null;
    const detail = hiddenDetailOf(describeField(field), isBesidePassword);
    return detail === null || canBeSeen(field) ? null : detail;
  }

  /**
   * Keep Chrome's `autofill` event from the page when a hidden field is among those about to be
   * filled in: it carries every value. A page only uses it to get its form ready.
   */
  #onAutofill(event: Event): void {
    const { autofillValues } = event as Event & { autofillValues?: Iterable<{ field: unknown }> };
    for (const { field } of autofillValues ?? []) {
      if (this.#hiddenDetailIn(field) !== null) {
        event.stopImmediatePropagation();
        return;
      }
    }
  }

  /** Empty a field that was just filled in, when it can't be seen. */
  #onInput(event: Event): void {
    const field = event.composedPath()[0];
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
      return;
    }
    if (!isTrusted(event) || field.value === "" || !field.matches(":autofill")) {
      return;
    }
    const detail = this.#hiddenDetailIn(field);
    if (detail === null) {
      return;
    }
    this.#emptied.set(field, { value: field.value, detail, wasSeen: false });
    field.value = "";
    this.#timer ??= window.setInterval(() => this.#look(), LOOK_EVERY_MILLISECONDS);
    this.#tell();
  }

  /** Say so once when a form won't go without a field that was emptied. */
  #onInvalid(event: Event): void {
    const field = event.composedPath()[0] as FilledField;
    const emptied = this.#emptied.get(field);
    if (emptied !== undefined && !this.#needed.has(field) && navigator.userActivation.isActive) {
      this.#needed.add(field);
      this.#listener.needed(emptied.detail);
    }
  }

  /** Put back what the page shows now, and forget fields that are gone or filled in again. */
  #look(): void {
    let hasChanged = false;
    for (const [field, emptied] of this.#emptied) {
      if (!field.isConnected || field.value !== "") {
        this.#emptied.delete(field);
        hasChanged = true;
        continue;
      }
      const isSeen = canBeSeen(field);
      if (isSeen && emptied.wasSeen) {
        this.#fill(field, emptied);
        hasChanged = true;
      }
      // Twice in a row, so a field shown for a moment stays empty.
      emptied.wasSeen = isSeen;
    }
    if (hasChanged) {
      this.#tell();
    }
  }

  /** Put one field's value back, as typing would. */
  #fill(field: FilledField, { value }: Emptied): void {
    this.#emptied.delete(field);
    field.value = value;
    field.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /** Put everything back, and leave this page's fields alone from now on. */
  stop(): void {
    this.#isDone = true;
    this.putBack();
  }

  /** Put everything back. */
  putBack(): void {
    for (const [field, emptied] of [...this.#emptied]) {
      if (field.isConnected && field.value === "") {
        this.#fill(field, emptied);
      }
    }
    this.#emptied.clear();
    this.#tell();
  }

  /** Say what is emptied now, and stop looking when nothing is. */
  #tell(): void {
    if (this.#emptied.size === 0) {
      window.clearInterval(this.#timer ?? undefined);
      this.#timer = null;
    }
    const held = new Set([...this.#emptied.values()].map(({ detail }) => detail));
    this.#listener.changed(HIDDEN_DETAILS.filter((detail) => held.has(detail)));
  }
}
