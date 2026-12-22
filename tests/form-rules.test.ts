/** Which fields are watched and what they hold, and which controls count as pressing Submit. */
import { describe, expect, it } from "vitest";

import { looksLikeEmail } from "../src/core/disguises.ts";
import { kindOfField, sendingReachOf } from "../src/core/form-rules.ts";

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
    expect(kindOfField(input("text", "new-password"))).toBe("password");
    expect(kindOfField(input("text", "passport number"))).toBe("text");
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

describe("sendingReachOf", () => {
  it("sends the form a submit button or a button with sending words belongs to", () => {
    for (const button of [
      control("BUTTON", "", "Go"),
      control("BUTTON", "submit", "→"),
      control("INPUT", "submit", ""),
      control("BUTTON", "button", "Place order"),
      control("A", "", "Log in"),
      control("DIV", "", "Sign up"),
    ]) {
      expect(sendingReachOf(button), button.words).toBe("own-form");
    }
  });

  it("sends every form from a clear sending button outside them", () => {
    expect(sendingReachOf(control("BUTTON", "button", "Subscribe", false))).toBe("every-form");
    expect(sendingReachOf(control("DIV", "", "Sign up", false, "button"))).toBe("every-form");
    expect(sendingReachOf(control("SPAN", "", "Log in", false))).toBe("every-form");
  });

  it("knows sending words in other languages, as whole words", () => {
    for (const words of [
      "Anmelden",
      "Se connecter",
      "Iniciar sesión",
      "登录",
      "ログイン",
      "Войти",
    ]) {
      expect(sendingReachOf(control("DIV", "", words)), words).toBe("own-form");
    }
    expect(sendingReachOf(control("DIV", "", "Kupfer"))).toBe("nothing");
  });

  it("doesn't send a form from a cookie banner's or a carousel's button", () => {
    for (const words of ["OK", "Next", "Save my choices", "Accept and continue"]) {
      expect(sendingReachOf(control("BUTTON", "button", words, false)), words).toBe("own-form");
    }
  });

  it("sends nothing from buttons that change the view, or from links and text in passing", () => {
    expect(sendingReachOf(control("BUTTON", "", "Show password"))).toBe("nothing");
    expect(sendingReachOf(control("BUTTON", "button", "Clear"))).toBe("nothing");
    expect(sendingReachOf(control("BUTTON", "button", "Accept cookies", false))).toBe("nothing");
    expect(sendingReachOf(control("A", "", "Next", false))).toBe("nothing");
    const sentence = "Already have an account? Log in here instead";
    expect(sendingReachOf(control("P", "", sentence, false))).toBe("nothing");
    expect(sendingReachOf(control("INPUT", "checkbox", "Join the newsletter"))).toBe("nothing");
  });
});
