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

/** How long the guard waits for an answer before it lets the page go on, in milliseconds. */
const ANSWER_WITHIN_MILLISECONDS = 500;

/** The guard's end of the line. */
export interface GuardEnd {
  /** Tell the content script of a hold. */
  report(hold: unknown): void;
  /** Ask the content script something; null when no answer came in time. */
  ask(question: unknown): Promise<unknown>;
}

/** Open the guard's end: `onSettings` gets the settings. */
export function openGuardEnd(onSettings: (settings: unknown) => void): GuardEnd {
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
  const waiting = new Map<number, (answer: unknown) => void>();
  let nextQuestion = 1;
  receive(`${name}:answer`, (value) => {
    const { id, answer } = value as { id: number; answer: unknown };
    waiting.get(id)?.(answer);
  });
  return {
    report: (hold) => send(`${name}:held`, hold),
    ask: (question) => {
      const id = nextQuestion;
      nextQuestion += 1;
      return new Promise<unknown>((resolve) => {
        waiting.set(id, resolve);
        setTimeout(() => resolve(null), ANSWER_WITHIN_MILLISECONDS);
        send(`${name}:question`, { id, question });
      }).finally(() => waiting.delete(id));
    },
  };
}

/** The content script's end of the line. */
export interface ContentEnd {
  /** Whether the guard answered: it is not there on a page opened while the site was paused. */
  readonly hasGuard: boolean;
  /** Tell the guard the settings. */
  sendSettings(settings: unknown): void;
}

/** Open the content script's end: `onReport` gets the guard's reports, `onQuestion` answers it. */
export function openContentEnd(
  onReport: (report: unknown) => void,
  onQuestion: (question: unknown) => Promise<unknown>,
): ContentEnd {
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
    receive(`${name}:question`, (value) => {
      const { id, question } = value as { id: number; question: unknown };
      void onQuestion(question).then((answer) => send(`${name}:answer`, { id, answer }));
    });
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
