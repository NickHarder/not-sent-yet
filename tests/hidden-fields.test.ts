/** Which hidden fields are emptied, and the words about them. */
import { describe, expect, it } from "vitest";
import { hiddenDetailOf } from "../src/core/hidden-fields.ts";
import { hiddenLineWords, hiddenNoteWords } from "../src/core/wording.ts";
import { contentMessageFrom, showHiddenNoteMessageFrom } from "../src/messages.ts";

/** A text field with this `autocomplete` and these words. */
function field(autocomplete: string, words = "", type = "text") {
  return { tagName: "input", type, autocomplete, words };
}

describe("hiddenDetailOf", () => {
  it("names what Chrome fills in, by autocomplete or by the field's words", () => {
    expect(hiddenDetailOf(field("cc-number"), false)).toBe("card details");
    expect(hiddenDetailOf(field("cc-name"), false)).toBe("card details");
    expect(hiddenDetailOf(field("shipping street-address"), false)).toBe("address");
    expect(hiddenDetailOf(field("tel-national"), false)).toBe("phone number");
    expect(hiddenDetailOf(field("given-name"), false)).toBe("name");
    expect(hiddenDetailOf(field("organization"), false)).toBe("company");
    expect(hiddenDetailOf(field("", "city shipping_city"), false)).toBe("address");
    expect(hiddenDetailOf(field("", "Email address"), false)).toBe("email address");
    expect(hiddenDetailOf(field("", "x1"), false)).toBe("other details");
  });

  it("leaves signing in alone", () => {
    expect(hiddenDetailOf(field("", "pw", "password"), true)).toBeNull();
    expect(hiddenDetailOf(field("current-password"), false)).toBeNull();
    expect(hiddenDetailOf(field("username"), false)).toBeNull();
    expect(hiddenDetailOf(field("one-time-code"), false)).toBeNull();
    expect(hiddenDetailOf(field("email"), true)).toBeNull();
    expect(hiddenDetailOf(field("", "user_name"), true)).toBeNull();
    expect(hiddenDetailOf(field("", "x1"), true)).toBeNull();
    // A sign-up form has a password too, and no use for a hidden phone number.
    expect(hiddenDetailOf(field("tel"), true)).toBe("phone number");
  });
});

describe("words about hidden fields", () => {
  it("lists what was emptied", () => {
    expect(hiddenNoteWords(["address", "phone number", "name"], false)).toBe(
      "Not sent yet: autofill put your address, phone number and name in hidden fields. They were emptied.",
    );
    expect(hiddenNoteWords(["phone number"], true)).toBe(
      "Not sent yet: this form needs a hidden field, your phone number.",
    );
    expect(hiddenLineWords(["phone number"])).toBe("Hidden fields emptied: phone number.");
    expect(hiddenLineWords([])).toBe("");
  });

  it("takes only known words from a message", () => {
    expect(
      contentMessageFrom({ type: "hidden-fields", details: ["name", "<b>"], needed: "x" }),
    ).toEqual({ type: "hidden-fields", details: ["name"], needed: null });
    expect(showHiddenNoteMessageFrom({ type: "show-hidden-note", details: ["x"] })).toBeNull();
  });
});
