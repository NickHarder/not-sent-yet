/**
 * The page guard: runs in the page's own world before any of its scripts, remembers what the
 * person types, and refuses requests that would carry it to a tracker before they submit. It
 * covers the ways a script sends data with a body (`fetch`, `XMLHttpRequest`, `sendBeacon`,
 * `WebSocket`) and the address of a new image, script or frame. Chrome's network rules, set by the
 * service worker, catch addresses the guard can't see.
 *
 * A held request fails the way a blocked one does, so the page carries on. Each hold is reported
 * to the content script as a `not-sent-yet:held` event carrying words, never the typed value.
 * Wrapped functions are Proxies of the originals, so they still read as native code.
 */
import { destinationOf, type Hold, holdFor } from "../core/hold-rules.ts";
import { TypedMemory } from "../core/typed-memory.ts";
import { EVERY_FORM_KEY, watchFields } from "./field-watcher.ts";

/** The event the guard reports a hold with. */
export const HELD_EVENT = "not-sent-yet:held";

/** How a request was going to leave, for the report. */
export type Channel = "fetch" | "xhr" | "beacon" | "websocket" | "element";

/** What a hold report carries: words about the hold, never what was typed. */
export interface HeldReport extends Hold {
  readonly channel: Channel;
}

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
    return new TextDecoder("utf-8", { fatal: false }).decode(body as ArrayBuffer);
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
    return await (body as Blob).text();
  } catch {
    return "";
  }
}

/** Start the guard in this frame. */
export function startGuard(isStrict: boolean): void {
  const memory = new TypedMemory();
  const pageHost = pageHostOf();
  const dispatch = EventTarget.prototype.dispatchEvent;
  const CustomEventKind = CustomEvent;
  const stringify = JSON.stringify;

  watchFields(window, {
    typed: (fieldKey, formKey, kind, value) => memory.remember(fieldKey, formKey, kind, value),
    submitted: (formKey) => (formKey === EVERY_FORM_KEY ? memory.clear() : memory.release(formKey)),
  });

  /** Decide on a request; report and return true when it is held. */
  const isHeld = (address: string, body: string, channel: Channel): boolean => {
    const destination = destinationOf(address, location.href);
    if (destination === null) {
      return false;
    }
    const hold = holdFor(destination, pageHost, [destination.href, body], memory, isStrict);
    if (hold === null) {
      return false;
    }
    const report: HeldReport = { ...hold, channel };
    dispatch.call(document, new CustomEventKind(HELD_EVENT, { detail: stringify(report) }));
    return true;
  };

  /** The address of what `fetch` was given. */
  const addressOfFetchInput = (input: unknown): string => {
    if (input instanceof Request) {
      return input.url;
    }
    return input instanceof URL ? input.href : String(input);
  };

  window.fetch = new Proxy(window.fetch, {
    apply(original, thisArgument, argumentList: unknown[]) {
      if (!memory.isHolding) {
        return Reflect.apply(original, thisArgument, argumentList);
      }
      const [input, init] = argumentList as [unknown, RequestInit | undefined];
      return (async () => {
        let body = "";
        if (init?.body !== undefined && init.body !== null) {
          body = await bodyText(init.body);
        } else if (input instanceof Request && input.body !== null) {
          body = await input
            .clone()
            .text()
            .catch(() => "");
        }
        if (isHeld(addressOfFetchInput(input), body, "fetch")) {
          throw new TypeError("Failed to fetch");
        }
        return Reflect.apply(original, thisArgument, argumentList) as Promise<Response>;
      })();
    },
  });

  const requestAddresses = new WeakMap<XMLHttpRequest, string>();
  const xhrPrototype = XMLHttpRequest.prototype;
  xhrPrototype.open = new Proxy(xhrPrototype.open, {
    apply(original, request: XMLHttpRequest, argumentList: unknown[]) {
      requestAddresses.set(request, String(argumentList[1]));
      return Reflect.apply(original, request, argumentList);
    },
  });
  /** Fail a held request the way a network error does. */
  const failRequest = (request: XMLHttpRequest): void => {
    setTimeout(() => {
      dispatch.call(request, new ProgressEvent("error"));
      dispatch.call(request, new ProgressEvent("loadend"));
    }, 0);
  };
  xhrPrototype.send = new Proxy(xhrPrototype.send, {
    apply(original, request: XMLHttpRequest, argumentList: unknown[]) {
      if (!memory.isHolding) {
        return Reflect.apply(original, request, argumentList);
      }
      const address = requestAddresses.get(request) ?? "";
      const text = syncBodyText(argumentList[0]);
      if (text !== null) {
        if (isHeld(address, text, "xhr")) {
          failRequest(request);
          return undefined;
        }
        return Reflect.apply(original, request, argumentList);
      }
      void bodyText(argumentList[0]).then((blobText) => {
        if (isHeld(address, blobText, "xhr")) {
          failRequest(request);
        } else {
          Reflect.apply(original, request, argumentList);
        }
      });
      return undefined;
    },
  });

  if (typeof navigator.sendBeacon === "function") {
    const originalBeacon = navigator.sendBeacon;
    Navigator.prototype.sendBeacon = new Proxy(originalBeacon, {
      apply(original, thisArgument, argumentList: unknown[]) {
        if (!memory.isHolding) {
          return Reflect.apply(original, thisArgument, argumentList);
        }
        const address = String(argumentList[0]);
        const text = syncBodyText(argumentList[1]);
        if (text !== null) {
          return isHeld(address, text, "beacon")
            ? true
            : Reflect.apply(original, thisArgument, argumentList);
        }
        void bodyText(argumentList[1]).then((blobText) => {
          if (!isHeld(address, blobText, "beacon")) {
            Reflect.apply(original, thisArgument, argumentList);
          }
        });
        return true;
      },
    });
  }

  WebSocket.prototype.send = new Proxy(WebSocket.prototype.send, {
    apply(original, socket: WebSocket, argumentList: unknown[]) {
      if (!memory.isHolding) {
        return Reflect.apply(original, socket, argumentList);
      }
      const text = syncBodyText(argumentList[0]);
      if (text !== null) {
        return isHeld(socket.url, text, "websocket")
          ? undefined
          : Reflect.apply(original, socket, argumentList);
      }
      void bodyText(argumentList[0]).then((blobText) => {
        if (!isHeld(socket.url, blobText, "websocket")) {
          Reflect.apply(original, socket, argumentList);
        }
      });
      return undefined;
    },
  });

  /** Guard the `src` setter of an element kind, so a pixel or script can't carry a value. */
  const guardSource = (prototype: object): void => {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "src");
    if (descriptor?.set === undefined) {
      return;
    }
    Object.defineProperty(prototype, "src", {
      ...descriptor,
      set: new Proxy(descriptor.set, {
        apply(original, element: Element, argumentList: unknown[]) {
          if (memory.isHolding && isHeld(String(argumentList[0]), "", "element")) {
            return undefined;
          }
          return Reflect.apply(original, element, argumentList);
        },
      }),
    });
  };
  guardSource(HTMLImageElement.prototype);
  guardSource(HTMLScriptElement.prototype);
  guardSource(HTMLIFrameElement.prototype);

  Element.prototype.setAttribute = new Proxy(Element.prototype.setAttribute, {
    apply(original, element: Element, argumentList: unknown[]) {
      if (
        memory.isHolding &&
        String(argumentList[0]).toLowerCase() === "src" &&
        (element instanceof HTMLImageElement ||
          element instanceof HTMLScriptElement ||
          element instanceof HTMLIFrameElement) &&
        isHeld(String(argumentList[1]), "", "element")
      ) {
        return undefined;
      }
      return Reflect.apply(original, element, argumentList);
    },
  });
}
