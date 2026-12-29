/**
 * Sharing typed memory between a parent page and the direct child frames it makes, before any of
 * the child frame's own scripts can run. The parent only answers direct entries of its `frames`
 * collection, at most once per child frame, and stops the event before page listeners can see it.
 */
import type { TypedMemoryReader } from "../core/hold-rules.ts";

/** A blank frame asks the page that made it to share its memory with this event. */
export const SHARE_EVENT = "not-sent-yet:share";

/** Kept before any page script can replace them. */
const addListener = EventTarget.prototype.addEventListener;
const dispatch = EventTarget.prototype.dispatchEvent;
const stopImmediatePropagation = Event.prototype.stopImmediatePropagation;
const CustomEventKind = CustomEvent;

/** The handshake payload a child frame dispatches on its parent document. */
interface ShareRequest {
  readonly frame: unknown;
  readonly receive: unknown;
}

/** Whether a candidate object is strictly equal to a direct child frame of `hostWindow`. */
function isDirectChildFrame(hostWindow: Window, candidate: object): candidate is Window {
  if (candidate === hostWindow) {
    return false;
  }
  try {
    const { frames } = hostWindow;
    for (let index = 0; index < frames.length; index += 1) {
      if (frames[index] === candidate) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/** Whether no script element exists yet in the frame's document. */
function hasNoScripts(frame: Window): boolean {
  try {
    return frame.document.scripts.length === 0;
  } catch {
    return false;
  }
}

/**
 * The memory of the page that made this frame, when that page is ours to read (a blank frame or one
 * of the same site): scripts send from such frames what was typed outside them.
 */
export function sharedMemories(currentWindow: Window = window): TypedMemoryReader[] {
  if (currentWindow.parent === currentWindow) {
    return [];
  }
  const found: TypedMemoryReader[] = [];
  try {
    const share = (reader: TypedMemoryReader): void => {
      found.push(reader);
    };
    dispatch.call(
      currentWindow.parent.document,
      new CustomEventKind(SHARE_EVENT, { detail: { frame: currentWindow, receive: share } }),
    );
  } catch {
    // Another site's page: nothing to share.
  }
  return found;
}

/**
 * Answer direct child frames this page makes, once per frame and only before any script exists in
 * that child's document. The reader only says whether a text holds typed values.
 */
export function shareMemory(reader: TypedMemoryReader, hostWindow: Window = window): void {
  const answeredFrames = new WeakSet<object>();
  addListener.call(
    hostWindow.document,
    SHARE_EVENT,
    (event) => {
      const { detail } = event as CustomEvent<unknown>;
      if (typeof detail !== "object" || detail === null) {
        return;
      }
      const { frame, receive } = detail as ShareRequest;
      if (
        typeof frame !== "object" ||
        frame === null ||
        typeof receive !== "function" ||
        !isDirectChildFrame(hostWindow, frame) ||
        answeredFrames.has(frame) ||
        !hasNoScripts(frame)
      ) {
        return;
      }
      answeredFrames.add(frame);
      stopImmediatePropagation.call(event);
      (receive as (shared: TypedMemoryReader) => void)(reader);
    },
    true,
  );
}
