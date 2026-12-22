/**
 * The page guard: runs in the page's own world before any of its scripts, remembers what the
 * person types, and refuses requests that would carry it to a tracker before they submit. It
 * covers the ways a script sends data with a body (`fetch`, `XMLHttpRequest`, `sendBeacon`,
 * `fetchLater`, `WebSocket`, a form sent into a frame) and the address of a new image, script or
 * frame. Chrome's network rules, set by the service worker, catch addresses the guard can't see.
 *
 * Typing can also be handed on for something else to send. Before it goes to a worker, whose sends
 * nothing can read, uploads to trackers are paused. And a frame that other windows talk to asks,
 * before it sends a tracker anything, whether that was typed in another frame.
 *
 * Requests that couldn't be held, such as the page's own, pass through untouched. A held one fails
 * the way a blocked one does, so the page carries on. Each hold is reported to the content script
 * over their private line (`guard-channel.ts`) in words, never the typed value. Wrapped functions
 * are Proxies of the originals, so they still read as native code.
 */
import { holdFor, type Suspect, suspectAt, type TypedMemoryReader } from "../core/hold-rules.ts";
import { siteOf } from "../core/sites.ts";
import { relayedTrackerAt, type Tracker, trackerAt } from "../core/trackers.ts";
import { MOST_CHARACTERS_SEARCHED, TypedMemory } from "../core/typed-memory.ts";
import type { AskAnswer, AskMessage, PauseWorkersMessage } from "../messages.ts";
import { EVERY_FORM_KEY, watchFields } from "./field-watcher.ts";
import { openGuardEnd } from "./guard-channel.ts";

/** What the content script tells the guard. */
export interface GuardSettings {
  /** False once the site is paused or the extension switched off: everything passes. */
  readonly isActive: boolean;
  /** Hold from every other site, not only known trackers. */
  readonly isStrict: boolean;
  /** Whether something may be typed in another frame of the tab. */
  readonly mayOthersType: boolean;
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

/** Limits on how much of a message to a worker is read. */
const MOST_MESSAGE_PARTS = 2000;
const MOST_MESSAGE_CHARACTERS = 64 * 1024;

/** The texts in a message to a worker: its strings, keys left out, and its bytes. */
function textsIn(message: unknown): string[] {
  const texts: string[] = [];
  const seen = new Set<unknown>();
  const parts = [message];
  let length = 0;
  for (let read = 0; read < parts.length && read < MOST_MESSAGE_PARTS; read += 1) {
    const part = parts[read];
    let text = "";
    if (typeof part === "string") {
      text = part;
    } else if (part instanceof ArrayBuffer || ArrayBuffer.isView(part)) {
      text = syncBodyText(part) ?? "";
    } else if (typeof part === "object" && part !== null && !seen.has(part)) {
      seen.add(part);
      const isList = Array.isArray(part) || part instanceof Set;
      const inside = part instanceof Map ? part.values() : isList ? part : Object.values(part);
      for (const value of inside as Iterable<unknown>) {
        if (parts.length >= MOST_MESSAGE_PARTS) {
          break;
        }
        parts.push(value);
      }
    }
    if (text !== "") {
      texts.push(text.slice(0, MOST_MESSAGE_CHARACTERS - length));
      length += text.length;
      if (length >= MOST_MESSAGE_CHARACTERS) {
        break;
      }
    }
  }
  return texts;
}

/** A request with a body to a tracker, from a frame that may have been handed another's typing. */
interface Relay {
  readonly tracker: Tracker;
  readonly site: string;
}

/** Start the guard in this frame. */
export function startGuard(): void {
  const memory = new TypedMemory();
  const pageHost = pageHostOf();
  const dispatch = EventTarget.prototype.dispatchEvent;
  const attribute = Element.prototype.getAttribute;
  let settings: GuardSettings = {
    isActive: true,
    isStrict: false,
    mayOthersType: window !== window.top,
  };
  const { report, ask } = openGuardEnd((sent) => {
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

  /** The closed shadow roots made on this page: fields in them are watched too. */
  const closedRoots = new WeakMap<Element, ShadowRoot>();
  Element.prototype.attachShadow = new Proxy(Element.prototype.attachShadow, {
    apply(original, element: Element, argumentList: unknown[]) {
      const root = Reflect.apply(original, element, argumentList) as ShadowRoot;
      if (root.mode === "closed") {
        closedRoots.set(element, root);
      }
      return root;
    },
  });

  /** Whether uploads from workers are paused for the typing as it is now. */
  let areWorkersPaused = false;

  watchFields(window, {
    typed: (fieldKey, formKey, kind, value) => {
      memory.remember(fieldKey, formKey, kind, value);
      areWorkersPaused = false;
      guardAfterTyping();
    },
    submitted: (formKey) => {
      areWorkersPaused = false;
      if (formKey === EVERY_FORM_KEY) {
        memory.clear();
      } else {
        memory.release(formKey);
      }
    },
    closedRootOf: (element) => closedRoots.get(element) ?? null,
  });

  /** Whether another window has sent this one a message, which could be what is typed there. */
  let hasHeardOthers = false;
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== null && event.source !== window) {
      hasHeardOthers = true;
      window.removeEventListener("message", onMessage, true);
    }
  };
  window.addEventListener("message", onMessage, true);

  /** A request to a tracker that may carry what is typed in another frame, or null. */
  const relayTo = (address: string): Relay | null => {
    if (!hasHeardOthers || !settings.isActive || !settings.mayOthersType) {
      return null;
    }
    const url = URL.parse(address, location.href);
    const tracker = url === null ? null : (trackerAt(url) ?? relayedTrackerAt(url));
    return url === null || tracker === null ? null : { tracker, site: siteOf(url.hostname) };
  };

  /** Ask whether a body carries what is typed in another frame; the hold is reported there. */
  const isRelayHeld = async (relay: Relay | null, body: string): Promise<boolean> => {
    if (relay === null || body === "") {
      return false;
    }
    const question: AskMessage = {
      type: "ask",
      text: body.slice(0, MOST_CHARACTERS_SEARCHED),
      company: relay.tracker.company,
      site: relay.site,
    };
    return ((await ask(question)) as AskAnswer | null)?.isHeld === true;
  };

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
      const isWatching = typed.isHolding || hasHeardOthers;
      const address = isWatching ? (isRequest ? input.url : String(input)) : "";
      const request = isWatching ? suspect(address) : null;
      const relay = isWatching ? relayTo(address) : null;
      if (request === null && relay === null) {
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
        if ((request !== null && isHeld(request, body)) || (await isRelayHeld(relay, body))) {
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
      // One that waits for its answer can't wait for ours.
      const relay = isAsync ? relayTo(address) : null;
      if (request === null && relay === null) {
        return Reflect.apply(original, xhr, argumentList);
      }
      /** Send, or fail with the browser's own error, thrown or as events, when held. */
      const finish = (isRefused: boolean): void => {
        if (isRefused) {
          originalOpen.call(xhr, "GET", FAILING_ADDRESS, isAsync);
          Reflect.apply(original, xhr, []);
        } else {
          Reflect.apply(original, xhr, argumentList);
        }
      };
      const decide = (body: string): void => {
        if (request !== null && isHeld(request, body)) {
          finish(true);
        } else if (relay === null) {
          finish(false);
        } else {
          void isRelayHeld(relay, body).then(finish);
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
        const address = String(argumentList[0]);
        const request = suspect(address);
        // A page on its way out has no time to ask.
        const relay = document.visibilityState === "hidden" ? null : relayTo(address);
        if (request === null && relay === null) {
          return Reflect.apply(original, thisArgument, argumentList);
        }
        const text = syncBodyText(argumentList[1]);
        if (text !== null && relay === null) {
          return (
            (request !== null && isHeld(request, text)) ||
            Reflect.apply(original, thisArgument, argumentList)
          );
        }
        void bodyText(argumentList[1]).then(async (body) => {
          const isRefused =
            (request !== null && isHeld(request, body)) || (await isRelayHeld(relay, body));
          if (!isRefused) {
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

  /** Messages waiting for uploads to be paused, by the worker or port they go to, in order. */
  const waitingPosts = new WeakMap<object, (() => void)[]>();

  /** Pause uploads to trackers, whoever on this page sends them, until the typing is sent. */
  const pauseWorkers = async (): Promise<void> => {
    const question: PauseWorkersMessage = { type: "pause-workers", host: pageHost };
    areWorkersPaused = (await ask(question)) === true;
  };

  /** Hold a message with typing in it back until uploads are paused, then pass it on as it was. */
  const guardPostMessage = (prototype: Worker | ServiceWorker | MessagePort): void => {
    prototype.postMessage = new Proxy(prototype.postMessage, {
      apply(original, receiver: object, argumentList: unknown[]) {
        const waiting = waitingPosts.get(receiver);
        const [message, options] = argumentList as [
          unknown,
          StructuredSerializeOptions | unknown[],
        ];
        const isWorthReading =
          typed.isHolding && !areWorkersPaused && message !== null && message !== undefined;
        if (waiting === undefined && !(isWorthReading && typed.findIn(textsIn(message)) !== null)) {
          return Reflect.apply(original, receiver, argumentList);
        }
        const transfer = (Array.isArray(options) ? options : (options?.transfer ?? [])) as
          | Transferable[]
          | [];
        let copy: [unknown, Transferable[]];
        try {
          // Copied now: the page may change the message right after.
          copy = structuredClone([message, [...transfer]], { transfer: [...transfer] });
        } catch {
          return Reflect.apply(original, receiver, argumentList);
        }
        const post = (): void => {
          Reflect.apply(original, receiver, copy);
        };
        if (waiting !== undefined) {
          waiting.push(post);
          return undefined;
        }
        const posts = [post];
        waitingPosts.set(receiver, posts);
        void pauseWorkers().then(() => {
          waitingPosts.delete(receiver);
          for (const next of posts) {
            next();
          }
        });
        return undefined;
      },
    });
  };

  let isGuardingAfterTyping = false;
  /** Guard what pages call too often to do so before the first typing. */
  const guardAfterTyping = (): void => {
    if (isGuardingAfterTyping) {
      return;
    }
    isGuardingAfterTyping = true;
    guardPostMessage(Worker.prototype);
    guardPostMessage(MessagePort.prototype);
    if (typeof ServiceWorker === "function") {
      guardPostMessage(ServiceWorker.prototype);
    }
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
