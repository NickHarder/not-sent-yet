/** The hashes against their published test vectors, and Base64 against Node's. */
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { base64Unpadded, md5Hex, sha1Hex, sha256Hex } from "../src/core/hashes.ts";

/** Strings of the lengths where padding changes: empty, short, 55, 56, 64 and 1000 bytes, and UTF-8. */
const SAMPLES = [
  "",
  "abc",
  "a".repeat(55),
  "a".repeat(56),
  "b".repeat(64),
  "c".repeat(1000),
  "jöe@exämple.com ✓",
];

describe("hashes", () => {
  it("match the RFC test vectors", () => {
    expect(md5Hex("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5Hex("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(sha1Hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it.each(SAMPLES)("agree with Node's crypto for %j", (sample) => {
    expect(md5Hex(sample)).toBe(createHash("md5").update(sample, "utf8").digest("hex"));
    expect(sha1Hex(sample)).toBe(createHash("sha1").update(sample, "utf8").digest("hex"));
    expect(sha256Hex(sample)).toBe(createHash("sha256").update(sample, "utf8").digest("hex"));
  });

  it("writes Base64 of UTF-8 without padding", () => {
    for (const sample of SAMPLES) {
      expect(base64Unpadded(sample)).toBe(
        Buffer.from(sample, "utf8").toString("base64").replace(/=+$/, ""),
      );
    }
  });
});
