/**
 * The note shown once on a page, bottom right, the first time something is held there: "Not sent
 * yet: your email address was kept from LiveRamp." It sits in a closed shadow root so the page's
 * styles can't reach it, is announced politely, never takes focus, and fades after a few seconds
 * (at once when the person prefers reduced motion). Its close button and Escape dismiss it.
 */

/** How long the note stays, in milliseconds. */
export const NOTE_STAYS_MILLISECONDS = 6000;

/** The note's styles, in the family's colours, light and dark. */
const NOTE_STYLE = `
:host { all: initial; }
.note {
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
  display: flex; align-items: center; gap: 10px; max-width: min(380px, calc(100vw - 32px));
  box-sizing: border-box; padding: 10px 10px 10px 14px;
  font: 500 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #1f2430; background: #f5f1e8; border: 1px solid #e4ded1; border-left: 4px solid #7a4e0b;
  border-radius: 10px; box-shadow: 0 6px 24px rgba(31, 36, 48, 0.18);
  transition: opacity 400ms ease, transform 400ms ease;
}
.note.leaving { opacity: 0; transform: translateY(8px); }
.words { margin: 0; text-wrap: balance; }
button {
  flex: none; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px;
  font: 600 18px/1 system-ui, sans-serif; color: #1f2430; background: transparent; cursor: pointer;
}
button.action {
  width: auto; padding: 0 12px; border: 1px solid #7a4e0b; border-radius: 14px;
  font: 600 13px/1 system-ui, sans-serif; color: #7a4e0b;
}
button:hover { background: #e4ded1; }
button:focus-visible { outline: 3px solid #7a4e0b; outline-offset: 1px; }
@media (prefers-color-scheme: dark) {
  .note { color: #f5f1e8; background: #141a28; border-color: #2a3142; border-left-color: #f6d67a; }
  button { color: #f5f1e8; }
  button.action { color: #f6d67a; border-color: #f6d67a; }
  button:hover { background: #2a3142; }
  button:focus-visible { outline-color: #f6d67a; }
}
@media (prefers-reduced-motion: reduce) { .note { transition: none; } }
`;

/** A button on the note. */
export interface NoteAction {
  readonly words: string;
  onPress(): void;
}

/** Notes that wait for an answer, which one that only tells something doesn't push away. */
const askingNotes = new WeakSet<Element>();

/** Show the note with these words, and maybe a button, on a document; one note at a time. */
export function showPageNote(document: Document, words: string, action?: NoteAction): void {
  const existing = document.querySelector("not-sent-yet-note");
  if (existing !== null && askingNotes.has(existing) && action === undefined) {
    return;
  }
  existing?.remove();
  const host = document.createElement("not-sent-yet-note");
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = NOTE_STYLE;
  const note = document.createElement("div");
  note.className = "note";
  note.setAttribute("role", "status");
  note.setAttribute("aria-live", "polite");
  const text = document.createElement("p");
  text.className = "words";
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Close this note");
  close.textContent = "×";
  note.append(text, close);
  if (action !== undefined) {
    askingNotes.add(host);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "action";
    button.textContent = action.words;
    button.addEventListener("click", () => {
      action.onPress();
      leave();
    });
    note.insertBefore(button, close);
  }
  root.append(style, note);

  // One with a button gives time to choose.
  const stays = NOTE_STAYS_MILLISECONDS * (action === undefined ? 1 : 2);
  let timer = 0;
  const leave = (): void => {
    window.clearTimeout(timer);
    document.removeEventListener("keydown", onKey, true);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      host.remove();
      return;
    }
    note.classList.add("leaving");
    window.setTimeout(() => host.remove(), 450);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      leave();
    }
  };
  close.addEventListener("click", leave);
  document.addEventListener("keydown", onKey, true);
  note.addEventListener("mouseenter", () => window.clearTimeout(timer));
  note.addEventListener("mouseleave", () => {
    timer = window.setTimeout(leave, stays / 2);
  });
  note.addEventListener("focusin", () => window.clearTimeout(timer));
  // In the top layer, so a sign-up form in a dialog doesn't cover it.
  host.popover = "manual";
  (document.body ?? document.documentElement).append(host);
  host.showPopover();
  // Screen readers announce words that arrive in a status, not ones it came with.
  window.setTimeout(() => {
    text.textContent = words;
  }, 50);
  timer = window.setTimeout(leave, stays);
}
