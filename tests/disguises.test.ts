/** The forms a typed value can take, and which of them Chrome's network rules can hold. */

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addressPatternsOf, type DetailKind, disguisesOf } from "../src/core/disguises.ts";

import { md5Hex, sha256Hex } from "../src/core/hashes.ts";

describe("disguisesOf", () => {
  it("covers an email address as typed, lowercased, in Base64 and hashed after normalising", () => {
    const texts = disguisesOf("  Jane.Doe@Example.com ", "email").map((disguise) => disguise.text);
    expect(texts).toContain("jane.doe@example.com");
    const base64 = Buffer.from("Jane.Doe@Example.com").toString("base64").toLowerCase();
    expect(texts.some((text) => base64.includes(text))).toBe(true);
    expect(texts).toContain(sha256Hex("jane.doe@example.com"));
    expect(texts).toContain(md5Hex("jane.doe@example.com"));
  });

  it("only hashes an email address once it looks complete", () => {
    const hows = disguisesOf("jane.doe@exa", "email").map((disguise) => disguise.how);
    expect(hows).not.toContain("hashed");
  });

  it("hashes phone numbers the ways ad platforms normalise them", () => {
    const texts = disguisesOf("(555) 010-4477", "phone").map((disguise) => disguise.text);
    expect(texts).toContain("5550104477");
    expect(texts).toContain(sha256Hex("15550104477"));
    expect(texts).toContain(sha256Hex("+15550104477"));
  });

  it("hashes a Gmail address without its dots, as Google asks sites to", () => {
    const texts = disguisesOf("Jane.Doe@gmail.com", "email").map((disguise) => disguise.text);
    expect(texts).toContain(sha256Hex("janedoe@gmail.com"));
    expect(texts).toContain(sha256Hex("jane.doe@gmail.com"));
  });

  it("covers SHA-256 in Base64, which Google's tag sends", () => {
    const digest = createHash("sha256").update("jane.doe@example.com");
    const texts = disguisesOf("jane.doe@example.com", "email").map((disguise) => disguise.text);
    expect(texts).toContain(digest.digest("base64url").toLowerCase());
  });

  it("finds a telling value inside a longer Base64 body, wherever it lines up", () => {
    for (const before of ["", "a", "ab", "abc"]) {
      const body = Buffer.from(`${before}jane.doe@example.com"}`).toString("base64").toLowerCase();
      const found = disguisesOf("jane.doe@example.com", "email").some(
        (disguise) => disguise.how === "encoded" && body.includes(disguise.text),
      );
      expect(found, before).toBe(true);
    }
  });

  it("marks short and common values as counting only whole", () => {
    const isWhole = (value: string, kind: DetailKind) => disguisesOf(value, kind)[0]?.isWholeValue;
    expect(isWhole("password", "password")).toBe(true);
    expect(isWhole("hunter22", "password")).toBe(false);
    expect(isWhole("jane@exa", "email")).toBe(true);
    expect(isWhole("jane@example.com", "email")).toBe(false);
    expect(isWhole("Rose", "name")).toBe(true);
    expect(isWhole("running shoes", "text")).toBe(true);
  });

  it("finds a card number without its spaces", () => {
    const texts = disguisesOf("4111 1111 1111 1111", "text").map((disguise) => disguise.text);
    expect(texts).toContain("4111111111111111");
  });

  it("skips plain text shorter than five characters and details shorter than three", () => {
    expect(disguisesOf("abcd", "text")).toEqual([]);
    expect(disguisesOf("ab", "email")).toEqual([]);
    expect(disguisesOf("abc", "email")).not.toEqual([]);
  });

  it("lists every form once", () => {
    const texts = disguisesOf("plainvalue", "text").map((disguise) => disguise.text);
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe("addressPatternsOf", () => {
  it("adds URL-encoded forms and drops forms a rule pattern can't hold", () => {
    const texts = addressPatternsOf("Jane Doe", "name").map((form) => form.pattern);
    expect(texts).toContain("=jane%20doe^");
    expect(texts).toContain("=jane+doe^");
    expect(texts).not.toContain("=jane doe^");
    expect(addressPatternsOf("a*b|c^d", "text").map((form) => form.pattern)).not.toContain(
      "=a*b|c^d^",
    );
  });

  it("keeps the raw and encoded forms of an email address", () => {
    const texts = addressPatternsOf("jane@example.com", "email").map((form) => form.pattern);
    expect(texts).toContain("jane@example.com");
    expect(texts).toContain("jane%40example.com");
  });
});
