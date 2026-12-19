/** The forms a typed value can take, and which of them Chrome's network rules can hold. */
import { describe, expect, it } from "vitest";

import { addressFormsOf, disguisesOf } from "../src/core/disguises.ts";
import { md5Hex, sha256Hex } from "../src/core/hashes.ts";

describe("disguisesOf", () => {
  it("covers an email address as typed, lowercased, in Base64 and hashed after normalising", () => {
    const texts = disguisesOf("  Jane.Doe@Example.com ", "email").map((disguise) => disguise.text);
    expect(texts).toContain("jane.doe@example.com");
    expect(texts).toContain(
      Buffer.from("Jane.Doe@Example.com").toString("base64").replace(/=+$/, "").toLowerCase(),
    );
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

describe("addressFormsOf", () => {
  it("adds URL-encoded forms and drops forms a rule pattern can't hold", () => {
    const texts = addressFormsOf("Jane Doe", "name").map((form) => form.text);
    expect(texts).toContain("jane%20doe");
    expect(texts).toContain("jane+doe");
    expect(texts).not.toContain("jane doe");
    expect(addressFormsOf("a*b|c^d", "text").map((form) => form.text)).not.toContain("a*b|c^d");
  });

  it("keeps the raw and encoded forms of an email address", () => {
    const texts = addressFormsOf("jane@example.com", "email").map((form) => form.text);
    expect(texts).toContain("jane@example.com");
    expect(texts).toContain("jane%40example.com");
  });
});
