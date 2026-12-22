/**
 * The private line between the page guard, in the page's own world, and the content script, in the
 * extension's. Both start before any of the page's scripts, so at that moment they agree on a
 * random event name the page never sees: it can't forge a report of a hold, listen to one, or
 * switch the guard off. Everything passes as JSON text, checked where it arrives.
 */

/** The guard offers the private name with this event; the content script takes it by cancelling. */
const OFFER_EVENT = "not-sent-yet:offer";

/** The content script asks for the private name with this event, in case the guard came first. */
const ASK_EVENT = "not-sent-yet:ask";

/** Kept before any page script can replace them. */
const addListener = EventTarget.prototype.addEventListener;
const removeListener = EventTarget.prototype.removeEventListener;
const dispatch = EventTarget.prototype.dispatchEvent;
const CustomEventKind = CustomEvent;
const { parse, stringify } = JSON;

/** Whether none of the page's scripts can have run yet, so an offer or an ask is ours. */
function isBeforePageScripts(): boolean {
  return document.scripts.length === 0;
}

/** Send a value on an event. */
function send(eventName: string, value: unknown): void {
  dispatch.call(document, new CustomEventKind(eventName, { detail: stringify(value) }));
}

/** Call a listener with each value that arrives on an event; malformed ones are dropped. */
function receive(eventName: string, listener: (value: unknown) => void): void {
  addListener.call(document, eventName, (event) => {
    let value: unknown;
    try {
      value = parse(String((event as CustomEvent).detail));
    } catch {
      return;
    }
    listener(value);
  });
}

/** Open the guard's end: `onSettings` gets the settings; the returned function sends a report. */
export function openGuardEnd(onSettings: (settings: unknown) => void): (report: unknown) => void {
  const name = Array.from(crypto.getRandomValues(new Uint32Array(4)), (word) =>
    word.toString(36),
  ).join("-");
  receive(`${name}:settings`, onSettings);
  const offer = (): boolean =>
    !dispatch.call(document, new CustomEventKind(OFFER_EVENT, { detail: name, cancelable: true }));
  if (!offer()) {
    const onAsk = (): void => {
      if (isBeforePageScripts() && offer()) {
        removeListener.call(document, ASK_EVENT, onAsk);
      }
    };
    addListener.call(document, ASK_EVENT, onAsk);
  }
  return (report) => send(`${name}:held`, report);
}

/** The content script's end of the line. */
export interface ContentEnd {
  /** Whether the guard answered: it is not there on a page opened while the site was paused. */
  readonly hasGuard: boolean;
  /** Tell the guard the settings. */
  sendSettings(settings: unknown): void;
}

/** Open the content script's end: `onReport` gets each of the guard's reports. */
export function openContentEnd(onReport: (report: unknown) => void): ContentEnd {
  let name: string | null = null;
  const onOffer = (event: Event): void => {
    const { detail } = event as CustomEvent<unknown>;
    if (name !== null || !isBeforePageScripts() || typeof detail !== "string") {
      return;
    }
    name = detail;
    event.preventDefault();
    removeListener.call(document, OFFER_EVENT, onOffer);
    receive(`${name}:held`, onReport);
  };
  addListener.call(document, OFFER_EVENT, onOffer);
  dispatch.call(document, new CustomEventKind(ASK_EVENT));
  return {
    get hasGuard() {
      return name !== null;
    },
    sendSettings(settings) {
      if (name !== null) {
        send(`${name}:settings`, settings);
      }
    },
  };
}
