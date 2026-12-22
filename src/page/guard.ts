/**
 * The page guard: runs in the page's own world before any of its scripts, remembers what the
 * person types, and refuses requests that would carry it to a tracker before they submit. It
 * covers the ways a script sends data with a body (`fetch`, `XMLHttpRequest`, `sendBeacon`,
 * `fetchLater`, `WebSocket`, a form sent into a frame) and the address of a new image, script or
 * frame. Chrome's network rules, set by the
 * service worker, catch addresses the guard can't see.
 *
 * Requests that couldn't be held, such as the page's own, pass through untouched. A held one fails
 * the way a blocked one does, so the page carries on. Each hold is reported to the content script
 * over their private line (`guard-channel.ts`) in words, never the typed value. Wrapped functions
 * are Proxies of the originals, so they still read as native code.
 */
import { holdFor, type Suspect, suspectAt, type TypedMemoryReader } from "../core/hold-rules.ts";
import { MOST_CHARACTERS_SEARCHED, TypedMemory } from "../core/typed-memory.ts";
import { EVERY_FORM_KEY, watchFields } from "./field-watcher.ts";
import { openGuardEnd } from "./guard-channel.ts";

/** What the content script tells the guard. */
export interface GuardSettings {
  /** False once the site is paused or the extension switched off: everything passes. */
  readonly isActive: boolean;
  /** Hold from every other site, not only known trackers. */
  readonly isStrict: boolean;
}

/** A blank frame asks the page that made it to share its memory with this event. */
const SHARE_EVENT = "not-sent-yet:share";

/** An address that always fails, so a held request ends in the browser's own network error. */
const FAILING_ADDRESS = "blob:not-sent-yet";

/** The host the page counts as itself: its own, or its parent's for a blank frame. */
function pageHostOf(): string {
  if (location.hostname !== "") {
    return location.hostname;
  }
  try {
    return window.parent.location.hostname;
  } catch {
    return "";
  }
}

/**
 * Most bytes of a body that are read, so a large upload isn't slowed: as many as are searched, at
 * up to three bytes a character.
 */
const MOST_BYTES_READ = 3 * MOST_CHARACTERS_SEARCHED;

/** Read the start of a stream of bytes as text. */
async function startOf(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  for await (const chunk of stream) {
    chunks.push(chunk);
    length += chunk.byteLength;
    if (length >= MOST_BYTES_READ) {
      break;
    }
  }
  return new Blob(chunks).text();
}

/** Whether bytes start as gzip does: trackers squeeze large bodies with it. */
function isGzip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** The bytes of a buffer or a view of one. */
function bytesOf(body: ArrayBuffer | ArrayBufferView): Uint8Array<ArrayBuffer> {
  return ArrayBuffer.isView(body)
    ? new Uint8Array(body.buffer as ArrayBuffer, body.byteOffset, body.byteLength)
    : new Uint8Array(body);
}

/** Read a request body that is already text-like; null when it has to be read asynchronously. */
function syncBodyText(body: unknown): string | null {
  if (body === null || body === undefined) {
    return "";
  }
  if (typeof body === "string") {
    return body;
  }
  if (body instanceof URLSearchParams) {
    return body.toString();
  }
  if (body instanceof FormData) {
    const parts: string[] = [];
    for (const [name, value] of body.entries()) {
      parts.push(`${name}=${typeof value === "string" ? value : ""}`);
    }
    return parts.join("&");
  }
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    const bytes = bytesOf(body);
    return isGzip(bytes) ? null : new TextDecoder().decode(bytes.subarray(0, MOST_BYTES_READ));
  }
  if (body instanceof Blob) {
    return null;
  }
  return "";
}

/** Read any request body as text. Streams and documents read as empty. */
async function bodyText(body: unknown): Promise<string> {
  const text = syncBodyText(body);
  if (text !== null) {
    return text;
  }
  try {
    const blob = body instanceof Blob ? body : new Blob([bytesOf(body as ArrayBuffer)]);
    if (isGzip(new Uint8Array(await blob.slice(0, 2).arrayBuffer()))) {
      return await startOf(blob.stream().pipeThrough(new DecompressionStream("gzip")));
    }
    return await blob.slice(0, MOST_BYTES_READ).text();
  } catch {
    return "";
  }
}

/** Start the guard in this frame. */
export function startGuard(): void {
  const memory = new TypedMemory();
  const pageHost = pageHostOf();
  const dispatch = EventTarget.prototype.dispatchEvent;
  const attribute = Element.prototype.getAttribute;
  let settings: GuardSettings = { isActive: true, isStrict: false };
  const report = openGuardEnd((sent) => {
    settings = sent as GuardSettings;
  });
  const readers = [memory, ...sharedMemories()];

  /** Every memory this frame may look in, read as one. */
  const typed: TypedMemoryReader = {
    get isHolding() {
      return settings.isActive && readers.some((reader) => reader.isHolding);
    },
    get isHoldingPassword() {
      return readers.some((reader) => reader.isHoldingPassword);
    },
    findIn(pieces, kinds) {
      for (const reader of readers) {
        const found = reader.findIn(pieces, kinds);
        if (found !== null) {
          return found;
        }
      }
      return null;
    },
  };
  shareMemory(typed);

  watchFields(window, {
    typed: (fieldKey, formKey, kind, value) => {
      memory.remember(fieldKey, formKey, kind, value);
      guardSetAttribute();
    },
    submitted: (formKey) => (formKey === EVERY_FORM_KEY ? memory.clear() : memory.release(formKey)),
  });

  /** A request to an address, if it could be held. */
  const suspect = (address: string): Suspect | null =>
    typed.isHolding ? suspectAt(address, location.href, pageHost, typed, settings.isStrict) : null;

  /** Decide on a suspect request; report and return true when it is held. */
  const isHeld = (request: Suspect, body: string): boolean => {
    const hold = holdFor(request, body, typed);
    if (hold !== null) {
      report(hold);
    }
    return hold !== null;
  };

  window.fetch = new Proxy(window.fetch, {
    apply(original, thisArgument, argumentList: unknown[]) {
      const [input, init] = argumentList as [unknown, RequestInit | undefined];
      const isRequest = input instanceof Request;
      const request = typed.isHolding ? suspect(isRequest ? input.url : String(input)) : null;
      if (request === null) {
        return Reflect.apply(original, thisArgument, argumentList);
      }
      return (async () => {
        let body = "";
        if (init?.body !== undefined && init.body !== null) {
          body = await bodyText(init.body);
        } else if (isRequest && input.body !== null && !input.bodyUsed) {
          body = await input
            .clone()
            .text()
            .catch(() => "");
        }
        if (isHeld(request, body)) {
          throw new TypeError("Failed to fetch");
        }
        return Reflect.apply(original, thisArgument, argumentList) as Promise<Response>;
      })();
    },
  });

  /** What `open` was given, for `send`. */
  const opened = new WeakMap<XMLHttpRequest, { address: string; isAsync: boolean }>();
  const xhrPrototype = XMLHttpRequest.prototype;
  const originalOpen = xhrPrototype.open;
  xhrPrototype.open = new Proxy(originalOpen, {
    apply(original, request: XMLHttpRequest, argumentList: unknown[]) {
      opened.set(request, {
        address: String(argumentList[1]),
        isAsync: argumentList.length < 3 || Boolean(argumentList[2]),
      });
      return Reflect.apply(original, request, argumentList);
    },
  });
  xhrPrototype.send = new Proxy(xhrPrototype.send, {
    apply(original, xhr: XMLHttpRequest, argumentList: unknown[]) {
      const { address, isAsync } = opened.get(xhr) ?? { address: "", isAsync: true };
      const request = suspect(address);
      if (request === null) {
        return Reflect.apply(original, xhr, argumentList);
      }
      /** Send, or fail with the browser's own error, thrown or as events, when held. */
      const decide = (body: string): void => {
        if (isHeld(request, body)) {
          originalOpen.call(xhr, "GET", FAILING_ADDRESS, isAsync);
          Reflect.apply(original, xhr, []);
        } else {
          Reflect.apply(original, xhr, argumentList);
        }
      };
      const text = syncBodyText(argumentList[0]);
      if (text === null && isAsync) {
        void bodyText(argumentList[0]).then(decide);
      } else {
        decide(text ?? "");
      }
      return undefined;
    },
  });

  if (typeof navigator.sendBeacon === "function") {
    Navigator.prototype.sendBeacon = new Proxy(navigator.sendBeacon, {
      apply(original, thisArgument, argumentList: unknown[]) {
        const request = suspect(String(argumentList[0]));
        if (request === null) {
          return Reflect.apply(original, thisArgument, argumentList);
        }
        const text = syncBodyText(argumentList[1]);
        if (text !== null) {
          return isHeld(request, text) || Reflect.apply(original, thisArgument, argumentList);
        }
        void bodyText(argumentList[1]).then((blobText) => {
          if (!isHeld(request, blobText)) {
            Reflect.apply(original, thisArgument, argumentList);
          }
        });
        return true;
      },
    });
  }

  const later = window as Window & { fetchLater?: (...argumentList: unknown[]) => unknown };
  if (typeof later.fetchLater === "function") {
    later.fetchLater = new Proxy(later.fetchLater, {
      apply(original, thisArgument, argumentList: unknown[]) {
        const [input, init] = argumentList as [unknown, RequestInit | undefined];
        const request = suspect(input instanceof Request ? input.url : String(input));
        if (request === null || !isHeld(request, syncBodyText(init?.body) ?? "")) {
          return Reflect.apply(original, thisArgument, argumentList);
        }
        // Asked for and at once called off, so the page gets the browser's own answer.
        const calledOff = new AbortController();
        const answer = Reflect.apply(original, thisArgument, [
          input,
          { ...init, signal: calledOff.signal },
        ]);
        calledOff.abort();
        return answer;
      },
    });
  }

  HTMLFormElement.prototype.submit = new Proxy(HTMLFormElement.prototype.submit, {
    apply(original, form: HTMLFormElement, argumentList: unknown[]) {
      // A form that a script sends into a frame is a hidden send; one that leaves the page isn't.
      const target = attribute.call(form, "target") ?? "";
      const isHidden = target !== "" && !target.startsWith("_");
      const request = isHidden ? suspect(attribute.call(form, "action") ?? "") : null;
      if (request !== null && isHeld(request, syncBodyText(new FormData(form)) ?? "")) {
        return undefined;
      }
      return Reflect.apply(original, form, argumentList);
    },
  });

  WebSocket.prototype.send = new Proxy(WebSocket.prototype.send, {
    apply(original, socket: WebSocket, argumentList: unknown[]) {
      const request = suspect(socket.url);
      if (request === null) {
        return Reflect.apply(original, socket, argumentList);
      }
      const text = syncBodyText(argumentList[0]);
      if (text !== null) {
        return isHeld(request, text) ? undefined : Reflect.apply(original, socket, argumentList);
      }
      void bodyText(argumentList[0]).then((blobText) => {
        if (!isHeld(request, blobText)) {
          Reflect.apply(original, socket, argumentList);
        }
      });
      return undefined;
    },
  });

  /** Whether an element's new address is held; it then fails to load, as a blocked one does. */
  const isSourceHeld = (element: Element, address: unknown): boolean => {
    const request = suspect(String(address));
    if (request === null || !isHeld(request, "")) {
      return false;
    }
    setTimeout(() => dispatch.call(element, new Event("error")), 0);
    return true;
  };

  /** The elements whose address can carry a value. */
  const sourceKinds = [HTMLImageElement, HTMLScriptElement, HTMLIFrameElement];
  for (const { prototype } of sourceKinds) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "src");
    if (descriptor?.set === undefined) {
      continue;
    }
    Object.defineProperty(prototype, "src", {
      ...descriptor,
      set: new Proxy(descriptor.set, {
        apply: (original, element: Element, argumentList: unknown[]) =>
          isSourceHeld(element, argumentList[0])
            ? undefined
            : Reflect.apply(original, element, argumentList),
      }),
    });
  }

  let isSetAttributeGuarded = false;
  /** Guard `setAttribute` too, from the first typing on: pages call it too often to do so before. */
  const guardSetAttribute = (): void => {
    if (isSetAttributeGuarded) {
      return;
    }
    isSetAttributeGuarded = true;
    Element.prototype.setAttribute = new Proxy(Element.prototype.setAttribute, {
      apply(original, element: Element, argumentList: unknown[]) {
        const isHeldSource =
          sourceKinds.some((kind) => element instanceof kind) &&
          String(argumentList[0]).toLowerCase() === "src" &&
          isSourceHeld(element, argumentList[1]);
        return isHeldSource ? undefined : Reflect.apply(original, element, argumentList);
      },
    });
  };
}

/**
 * The memory of the page that made this frame, when that page is ours to read (a blank frame or one
 * of the same site): scripts send from such frames what was typed outside them.
 */
function sharedMemories(): TypedMemoryReader[] {
  if (window.parent === window) {
    return [];
  }
  const found: TypedMemoryReader[] = [];
  try {
    const share = (reader: TypedMemoryReader): void => {
      found.push(reader);
    };
    window.parent.document.dispatchEvent(new CustomEvent(SHARE_EVENT, { detail: share }));
  } catch {
    // Another site's page: nothing to share.
  }
  return found;
}

/** Answer the frames this page makes. The reader only says whether a text holds typed values. */
function shareMemory(reader: TypedMemoryReader): void {
  document.addEventListener(SHARE_EVENT, (event) => {
    const { detail } = event as CustomEvent<unknown>;
    if (typeof detail === "function") {
      detail(reader);
    }
  });
}
