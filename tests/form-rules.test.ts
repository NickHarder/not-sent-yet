/** Which fields are watched and what they hold, and which controls count as pressing Submit. */
import { describe, expect, it } from "vitest";

import { isSubmitControl, kindOfField, looksLikeEmail } from "../src/core/form-rules.ts";

/** A text input described with some words. */
function input(type: string, words = "", autocomplete = "") {
  return { tagName: "INPUT", type, autocomplete, words };
}

describe("kindOfField", () => {
  it("tells kinds apart by type, autocomplete and words", () => {
    expect(kindOfField(input("email"))).toBe("email");
    expect(kindOfField(input("text", "newsletter_email"))).toBe("email");
    expect(kindOfField(input("tel"))).toBe("phone");
    expect(kindOfField(input("text", "mobile number"))).toBe("phone");
    expect(kindOfField(input("password"))).toBe("password");
    expect(kindOfField(input("text", "first_name"))).toBe("name");
    expect(kindOfField(input("text", "", "given-name"))).toBe("name");
    expect(kindOfField(input("text", "username"))).toBe("text");
    expect(kindOfField(input("text", "company name"))).toBe("text");
    expect(kindOfField({ tagName: "TEXTAREA", type: "", autocomplete: "", words: "message" })).toBe(
      "text",
    );
  });

  it("ignores fields that hold no typing", () => {
    for (const type of [
      "checkbox",
      "radio",
      "hidden",
      "number",
      "date",
      "file",
      "submit",
      "range",
    ]) {
      expect(kindOfField(input(type))).toBeNull();
    }
    expect(kindOfField({ tagName: "SELECT", type: "", autocomplete: "", words: "" })).toBeNull();
  });

  it("spots an email address by its shape", () => {
    expect(looksLikeEmail(" jane@example.org ")).toBe(true);
    expect(looksLikeEmail("jane@example")).toBe(false);
  });
});

/** A control described with some words. */
function control(tagName: string, type: string, words: string, isInForm = true, role = "") {
  return { tagName, type, role, words, isInForm };
}

describe("isSubmitControl", () => {
  it("counts submit buttons and buttons with sending words", () => {
    expect(isSubmitControl(control("BUTTON", "", "Go"))).toBe(true);
    expect(isSubmitControl(control("BUTTON", "submit", "→"))).toBe(true);
    expect(isSubmitControl(control("INPUT", "submit", ""))).toBe(true);
    expect(isSubmitControl(control("BUTTON", "button", "Continue", false))).toBe(true);
    expect(isSubmitControl(control("DIV", "", "Sign up", false, "button"))).toBe(true);
    expect(isSubmitControl(control("BUTTON", "button", "Place order"))).toBe(true);
  });

  it("doesn't count buttons that change the view or do something else", () => {
    expect(isSubmitControl(control("BUTTON", "", "Show password"))).toBe(false);
    expect(isSubmitControl(control("BUTTON", "button", "Clear"))).toBe(false);
    expect(isSubmitControl(control("BUTTON", "button", "Accept cookies", false))).toBe(false);
    expect(isSubmitControl(control("A", "", "Sign up", false))).toBe(false);
    expect(isSubmitControl(control("INPUT", "checkbox", "Remember me"))).toBe(false);
  });
});
