/** Remembering typed values by form, finding them inside requests, and releasing them on submit. */
import { describe, expect, it } from "vitest";

import { sha256Hex } from "../src/core/hashes.ts";
import {
  decodedForMatching,
  MOST_DISGUISES_PER_FIELD,
  TypedMemory,
} from "../src/core/typed-memory.ts";

/** A memory with an email typed one key at a time into a sign-up form. */
function memoryWithTypedEmail(): TypedMemory {
  const memory = new TypedMemory();
  const email = "jane.doe@example.com";
  for (let length = 1; length <= email.length; length += 1) {
    memory.remember("1", "signup", "email", email.slice(0, length));
  }
  return memory;
}

describe("TypedMemory", () => {
  it("finds a typed email in a body, an encoded address, Base64 and a hash", () => {
    const memory = memoryWithTypedEmail();
    expect(memory.findIn(['{"email":"jane.doe@example.com"}'])).toEqual({
      kind: "email",
      how: "as typed",
    });
    expect(memory.findIn(["https://t.example/p?e=jane.doe%40example.com"])).toEqual({
      kind: "email",
      how: "as typed",
    });
    expect(memory.findIn([`u=${btoa("jane.doe@example.com").replace(/=+$/, "")}`])).toEqual({
      kind: "email",
      how: "encoded",
    });
    expect(memory.findIn([`em=${sha256Hex("jane.doe@example.com")}`])).toEqual({
      kind: "email",
      how: "hashed",
    });
  });

  it("finds a half-typed value that a script sent while the person typed", () => {
    const memory = memoryWithTypedEmail();
    expect(memory.findIn(["q=jane.doe%40ex"])).toEqual({ kind: "email", how: "as typed" });
  });

  it("finds nothing in an unrelated request", () => {
    expect(memoryWithTypedEmail().findIn(["https://t.example/p?page=home&id=42"])).toBeNull();
  });

  it("releases one form on submit and keeps the others", () => {
    const memory = memoryWithTypedEmail();
    memory.remember("2", "search", "text", "winter boots");
    memory.release("signup");
    expect(memory.findIn(["jane.doe@example.com"])).toBeNull();
    expect(memory.findIn(["q=winter+boots"])).toEqual({ kind: "text", how: "as typed" });
    memory.release("search");
    expect(memory.isHolding).toBe(false);
  });

  it("limits a search to some kinds", () => {
    const memory = memoryWithTypedEmail();
    memory.remember("3", "signup", "password", "hunter2!");
    expect(memory.findIn(["jane.doe@example.com"], new Set(["password"]))).toBeNull();
    expect(memory.findIn(["p=hunter2!"], new Set(["password"]))).toEqual({
      kind: "password",
      how: "as typed",
    });
    expect(memory.isHoldingPassword).toBe(true);
  });

  it("doesn't take a short value inside a longer word, or a field's name, for the typed one", () => {
    const memory = new TypedMemory();
    memory.remember("1", "login", "password", "pass");
    for (const body of ["hasPassport=1", '{"pass":"other"}', "pass=other", "/passenger.js"]) {
      expect(memory.findIn([body]), body).toBeNull();
    }
    for (const body of ["p=pass&x=1", '{"p":"pass"}', "p=pass", "%7B%22p%22%3A%22pass%22%7D"]) {
      expect(memory.findIn([body]), body).toEqual({ kind: "password", how: "as typed" });
    }
  });

  it("doesn't take a search's first words for a page title that holds them", () => {
    const memory = new TypedMemory();
    memory.remember("1", "search", "text", "running s");
    expect(memory.findIn(["dt=Running%20Socks%20for%20Men"])).toBeNull();
    expect(memory.findIn(["q=running+s&page=1"])).not.toBeNull();
    expect(memory.findIn(["q=running%20s%20"])).not.toBeNull();
  });

  it("finds an email inside a tracker's Base64 JSON", () => {
    const body = Buffer.from('{"event":"typed","email":"jane.doe@example.com"}').toString("base64");
    expect(memoryWithTypedEmail().findIn([`data=${encodeURIComponent(body)}`])).toEqual({
      kind: "email",
      how: "encoded",
    });
  });

  it("doesn't look for a short value backwards or as hex, which could turn up by chance", () => {
    const memory = new TypedMemory();
    memory.remember("1", "f", "text", "tester");
    expect(memory.findIn(["xretsetx", "746573746572"])).toBeNull();
    memory.remember("1", "f", "text", "testers wanted, apply here");
    expect(memory.findIn(["ereh ylppa ,detnaw sretset"])).toEqual({ kind: "text", how: "encoded" });
  });

  it("keeps at most a set number of versions per field, the newest", () => {
    const memory = new TypedMemory();
    for (let index = 0; index < MOST_DISGUISES_PER_FIELD + 20; index += 1) {
      memory.remember("1", "f", "text", `value number ${index}`);
    }
    expect(memory.findIn(["value number 0&"])).toBeNull();
    expect(memory.findIn([`value number ${MOST_DISGUISES_PER_FIELD + 19}`])).not.toBeNull();
  });

  it("finds a typed email, Base64-encoded email, and password padded past 256 KiB", () => {
    const memory = new TypedMemory();
    memory.remember("1", "signup", "email", "jane.doe@example.com");
    memory.remember("2", "signup", "password", "hunter2!");
    const padding = " ".repeat(300 * 1024);
    expect(memory.findIn([`${padding}jane.doe@example.com`])).toEqual({
      kind: "email",
      how: "as typed",
    });
    const encodedEmail = btoa("jane.doe@example.com").replace(/=+$/, "");
    expect(memory.findIn([`${padding}${encodedEmail}`])).toEqual({
      kind: "email",
      how: "encoded",
    });
    expect(memory.findIn([`${padding}p=hunter2!`])).toEqual({
      kind: "password",
      how: "as typed",
    });
  });

  it("finds a typed email straddling the 256 KiB window boundary", () => {
    const memory = new TypedMemory();
    memory.remember("1", "signup", "email", "jane.doe@example.com");
    const payload = `${" ".repeat(256 * 1024 - 5)}jane.doe@example.com`;
    expect(memory.findIn([payload])).toEqual({
      kind: "email",
      how: "as typed",
    });
  });

  it("finds a typed email appended at the tail after 2 MiB of padding", () => {
    const memory = new TypedMemory();
    memory.remember("1", "signup", "email", "jane.doe@example.com");
    const payload = `${" ".repeat(2 * 1024 * 1024)}jane.doe@example.com`;
    expect(memory.findIn([payload])).toEqual({
      kind: "email",
      how: "as typed",
    });
  });
});

describe("decodedForMatching", () => {
  it("decodes twice, turns + into spaces and survives malformed escapes", () => {
    expect(decodedForMatching("a%2540b+c")).toBe("a@b c");
    expect(decodedForMatching("100%+off%40x")).toBe("100% off@x");
  });
});
