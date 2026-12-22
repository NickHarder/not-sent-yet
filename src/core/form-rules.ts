/**
 * The rules about forms that the page guard and the field watcher share: which fields hold
 * details worth keeping, what kind each is, and which controls count as pressing Submit.
 * They take plain descriptions of elements, so they are tested without a page.
 */
import type { DetailKind } from "./disguises.ts";

/** What the rules need to know about a text field. */
export interface FieldDescription {
  readonly tagName: string;
  readonly type: string;
  readonly autocomplete: string;
  /** The field's name, id, placeholder and label words, joined. */
  readonly words: string;
}

/** Input types whose typing is watched; checkboxes, dates, numbers and the like hold no prose. */
const WATCHED_INPUT_TYPES = new Set(["text", "email", "tel", "password", "search", "url", ""]);

/** Words that mark a field as a password, whatever its type: "Show password" makes it plain text. */
const PASSWORD_WORDS = /passw(or)?d|passcode|passphrase|\bpwd\b/i;

/** Words that mark a field as an email address. */
const EMAIL_WORDS = /e-?mail/i;

/** Words that mark a field as a phone number. */
const PHONE_WORDS = /phone|mobile|\btel\b|cell/i;

/** Words that mark a field as a person's name, and not a user name or a company. */
const NAME_WORDS = /(^|[^a-z])(first|last|full|given|family|sur)?_?-? ?name/i;

/** Words that a name-like field carries when it is not a person's name. */
const NOT_A_PERSON =
  /user|company|business|organi[sz]ation|card|street|city|file|domain|display|nick/i;

/** The kind of detail a field holds, or null when its typing is not watched. */
export function kindOfField(field: FieldDescription): DetailKind | null {
  const tagName = field.tagName.toLowerCase();
  const type = field.type.toLowerCase();
  if (tagName === "textarea") {
    return "text";
  }
  if (tagName !== "input" || !WATCHED_INPUT_TYPES.has(type)) {
    return null;
  }
  const autocomplete = field.autocomplete.toLowerCase();
  if (type === "password" || /password/.test(autocomplete) || PASSWORD_WORDS.test(field.words)) {
    return "password";
  }
  if (type === "email" || /email/.test(autocomplete) || EMAIL_WORDS.test(field.words)) {
    return "email";
  }
  if (type === "tel" || /\btel/.test(autocomplete) || PHONE_WORDS.test(field.words)) {
    return "phone";
  }
  if (
    /(^|\s)(name|given-name|family-name|additional-name)(\s|$)/.test(autocomplete) ||
    (NAME_WORDS.test(field.words) && !NOT_A_PERSON.test(field.words))
  ) {
    return "name";
  }
  return "text";
}

/** What the rules need to know about a clicked control. */
export interface ControlDescription {
  readonly tagName: string;
  /** The `type` attribute as written, empty when absent. */
  readonly type: string;
  readonly role: string;
  /** The control's visible words, its value, and its aria-label, joined. */
  readonly words: string;
  /** Whether the control belongs to a `<form>`. */
  readonly isInForm: boolean;
}

/** What pressing a control sends: its own form, every form in the frame, or nothing. */
export type SendingReach = "own-form" | "every-form" | "nothing";

/** Words that send a form, wherever the button sits. */
const SENDING_WORDS =
  /\b(submit|send|sign ?(in|up|on)|log ?(in|on)|subscribe|join|register|create( an| your| my)? account|(place|complete)( my| your)? order|buy now|pay( now)?|check ?out|request|book|reserve)\b/i;

/** The same in other languages, for buttons that aren't marked as submit buttons. */
const SENDING_WORDS_ELSEWHERE = new RegExp(
  [
    `(?<!\\p{L})(${[
      "anmelden|einloggen|registrieren|(ab)?senden|abschicken|abonnieren|bestellen|kaufen|bezahlen",
      "(se )?connecter|connexion|s.inscrire|envoyer|valider|commander|payer|s.abonner",
      "iniciar sesión|entrar|acceder|enviar|registrarse|suscribirse|comprar|pagar",
      "cadastrar|inscrever-se|assinar|accedi|invia|registrati|iscriviti|acquista|paga",
      "inloggen|aanmelden|registreren|verzenden|versturen|betalen|logga in|skicka|log ind|logg inn",
      "zaloguj( się)?|wyślij|zarejestruj( się)?|kup|zapłać|giriş yap|gönder|kaydol|üye ol|satın al",
      "войти|отправить|зарегистрироваться|подписаться|купить|оплатить",
    ].join("|")})(?!\\p{L})`,
    "ログイン|サインイン|送信|登録|購入|登录|登入|提交|注册|註冊|发送|發送|购买|支付",
    "로그인|제출|가입|보내기|결제|구매",
  ].join("|"),
  "iu",
);

/**
 * Words that send the form a button belongs to, but outside any form are as likely a cookie banner's
 * or a carousel's: "OK", "Next", "Save".
 */
const MOVING_ON_WORDS =
  /\b(continue|next|save|confirm|apply|get started|start|search|go|ok|done|verify|download|post|reply|comment)\b/i;

/** Words on a button that only change the form's view: showing a password, clearing, closing. */
const VIEW_WORDS = /\b(show|hide|toggle|clear|cancel|close|back|remove|delete|edit)\b/i;

/** Most words in a link or a plain element that acts as a button; more is a sentence. */
const MOST_BUTTON_WORDS = 4;

/** What pressing a control sends. */
export function sendingReachOf(control: ControlDescription): SendingReach {
  const tagName = control.tagName.toLowerCase();
  const type = control.type.toLowerCase();
  const { isInForm } = control;
  const isInput = tagName === "input";
  if (isInput && (type === "submit" || type === "image")) {
    return isInForm ? "own-form" : "every-form";
  }
  if (isInput && type !== "button") {
    return "nothing";
  }
  const words = control.words.trim();
  const isButton = isInput || tagName === "button" || control.role.toLowerCase() === "button";
  if (!isButton && words.split(/\s+/).length > MOST_BUTTON_WORDS) {
    return "nothing";
  }
  const isSending = SENDING_WORDS.test(words) || SENDING_WORDS_ELSEWHERE.test(words);
  const isMovingOn = MOVING_ON_WORDS.test(words);
  if (VIEW_WORDS.test(words) && !isSending && !isMovingOn) {
    return "nothing";
  }
  if (isInForm) {
    const isSubmitButton = tagName === "button" && (type === "" || type === "submit");
    return isSubmitButton || isSending || (isButton && isMovingOn) ? "own-form" : "nothing";
  }
  if (isSending) {
    return "every-form";
  }
  return isButton && isMovingOn ? "own-form" : "nothing";
}
