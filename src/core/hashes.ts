/**
 * MD5, SHA-1 and SHA-256 of a string's UTF-8 bytes, as lowercase hex, computed synchronously.
 *
 * Trackers hash an email address or phone number before sending it ("hashed matching"), so Not
 * Sent Yet hashes what you type the same ways to recognise it in a request. The page's
 * `crypto.subtle` is asynchronous, missing on plain-http pages and can be replaced by the page,
 * so these are written out here. They are checked against the published test vectors.
 */

/** The bytes of a string in UTF-8. */
export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Lowercase hex of a list of 32-bit words, each written big-endian or little-endian. */
function wordsToHex(words: readonly number[], littleEndian: boolean): string {
  let hex = "";
  for (const word of words) {
    for (let byteIndex = 0; byteIndex < 4; byteIndex += 1) {
      const shift = littleEndian ? byteIndex * 8 : 24 - byteIndex * 8;
      hex += ((word >>> shift) & 0xff).toString(16).padStart(2, "0");
    }
  }
  return hex;
}

/**
 * Pad a message the way MD5 and the SHA family do: a 1 bit, zeros, then the length in bits in the
 * last 8 bytes, little-endian for MD5 and big-endian for SHA.
 */
function padded(message: Uint8Array, littleEndianLength: boolean): DataView {
  const paddedLength = Math.ceil((message.length + 9) / 64) * 64;
  const bytes = new Uint8Array(paddedLength);
  bytes.set(message);
  bytes[message.length] = 0x80;
  const view = new DataView(bytes.buffer);
  const bitLength = message.length * 8;
  const low = bitLength >>> 0;
  const high = Math.floor(bitLength / 0x100000000) >>> 0;
  if (littleEndianLength) {
    view.setUint32(paddedLength - 8, low, true);
    view.setUint32(paddedLength - 4, high, true);
  } else {
    view.setUint32(paddedLength - 8, high, false);
    view.setUint32(paddedLength - 4, low, false);
  }
  return view;
}

/** Rotate a 32-bit word left. */
function rotateLeft(word: number, bits: number): number {
  return ((word << bits) | (word >>> (32 - bits))) >>> 0;
}

/** Rotate a 32-bit word right. */
function rotateRight(word: number, bits: number): number {
  return ((word >>> bits) | (word << (32 - bits))) >>> 0;
}

/** MD5's per-step shift amounts. */
const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14,
  20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6,
  10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
] as const;

/** MD5's per-step constants, the integer part of 2^32 × |sin(i + 1)|. */
const MD5_CONSTANTS = Array.from(
  { length: 64 },
  (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) >>> 0,
);

/** MD5 of a string's UTF-8 bytes, as 32 lowercase hex digits. */
export function md5Hex(text: string): string {
  const view = padded(utf8Bytes(text), true);
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const block = new Array<number>(16).fill(0);
  for (let offset = 0; offset < view.byteLength; offset += 64) {
    for (let wordIndex = 0; wordIndex < 16; wordIndex += 1) {
      block[wordIndex] = view.getUint32(offset + wordIndex * 4, true);
    }
    let [a, b, c, d] = state as [number, number, number, number];
    for (let step = 0; step < 64; step += 1) {
      let mixed: number;
      let wordIndex: number;
      if (step < 16) {
        mixed = (b & c) | (~b & d);
        wordIndex = step;
      } else if (step < 32) {
        mixed = (d & b) | (~d & c);
        wordIndex = (5 * step + 1) % 16;
      } else if (step < 48) {
        mixed = b ^ c ^ d;
        wordIndex = (3 * step + 5) % 16;
      } else {
        mixed = c ^ (b | ~d);
        wordIndex = (7 * step) % 16;
      }
      const sum = (a + mixed + (MD5_CONSTANTS.at(step) ?? 0) + (block.at(wordIndex) ?? 0)) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotateLeft(sum, MD5_SHIFTS.at(step) ?? 0)) >>> 0;
    }
    state[0] = ((state[0] ?? 0) + a) >>> 0;
    state[1] = ((state[1] ?? 0) + b) >>> 0;
    state[2] = ((state[2] ?? 0) + c) >>> 0;
    state[3] = ((state[3] ?? 0) + d) >>> 0;
  }
  return wordsToHex(state, true);
}

/** SHA-1 of a string's UTF-8 bytes, as 40 lowercase hex digits. */
export function sha1Hex(text: string): string {
  const view = padded(utf8Bytes(text), false);
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const schedule = new Array<number>(80).fill(0);
  for (let offset = 0; offset < view.byteLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      schedule[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 80; index += 1) {
      schedule[index] = rotateLeft(
        (schedule.at(index - 3) ?? 0) ^
          (schedule.at(index - 8) ?? 0) ^
          (schedule.at(index - 14) ?? 0) ^
          (schedule.at(index - 16) ?? 0),
        1,
      );
    }
    let [a, b, c, d, e] = state as [number, number, number, number, number];
    for (let index = 0; index < 80; index += 1) {
      let mixed: number;
      let constant: number;
      if (index < 20) {
        mixed = (b & c) | (~b & d);
        constant = 0x5a827999;
      } else if (index < 40) {
        mixed = b ^ c ^ d;
        constant = 0x6ed9eba1;
      } else if (index < 60) {
        mixed = (b & c) | (b & d) | (c & d);
        constant = 0x8f1bbcdc;
      } else {
        mixed = b ^ c ^ d;
        constant = 0xca62c1d6;
      }
      const next = (rotateLeft(a, 5) + mixed + e + constant + (schedule.at(index) ?? 0)) >>> 0;
      e = d;
      d = c;
      c = rotateLeft(b, 30);
      b = a;
      a = next;
    }
    state[0] = ((state[0] ?? 0) + a) >>> 0;
    state[1] = ((state[1] ?? 0) + b) >>> 0;
    state[2] = ((state[2] ?? 0) + c) >>> 0;
    state[3] = ((state[3] ?? 0) + d) >>> 0;
    state[4] = ((state[4] ?? 0) + e) >>> 0;
  }
  return wordsToHex(state, false);
}

/** SHA-256's round constants. */
const SHA256_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
] as const;

/** SHA-256 of a string's UTF-8 bytes, as 64 lowercase hex digits. */
export function sha256Hex(text: string): string {
  const view = padded(utf8Bytes(text), false);
  const state = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const schedule = new Array<number>(64).fill(0);
  for (let offset = 0; offset < view.byteLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      schedule[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 64; index += 1) {
      const before15 = schedule.at(index - 15) ?? 0;
      const before2 = schedule.at(index - 2) ?? 0;
      const sigma0 = rotateRight(before15, 7) ^ rotateRight(before15, 18) ^ (before15 >>> 3);
      const sigma1 = rotateRight(before2, 17) ^ rotateRight(before2, 19) ^ (before2 >>> 10);
      schedule[index] =
        ((schedule.at(index - 16) ?? 0) + sigma0 + (schedule.at(index - 7) ?? 0) + sigma1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = state as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const first =
        (h + sum1 + choice + (SHA256_CONSTANTS.at(index) ?? 0) + (schedule.at(index) ?? 0)) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const second = (sum0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + first) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (first + second) >>> 0;
    }
    const finished = [a, b, c, d, e, f, g, h];
    for (let index = 0; index < 8; index += 1) {
      state[index] = ((state.at(index) ?? 0) + (finished.at(index) ?? 0)) >>> 0;
    }
  }
  return wordsToHex(state, false);
}

/** Base64 of a string's UTF-8 bytes, without `=` padding (trackers often strip it). */
export function base64Unpadded(text: string): string {
  let binary = "";
  for (const byte of utf8Bytes(text)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/=+$/, "");
}

/** Both Base64 alphabets of a text, once when they agree: the standard one and the one for addresses. */
function bothAlphabets(base64: string): string[] {
  return [...new Set([base64, base64.replace(/\+/g, "-").replace(/\//g, "_")])];
}

/**
 * The parts of a text's Base64 that stay the same wherever the text sits inside a longer encoded
 * body, such as a tracker's Base64 JSON: one for each of the three ways it can line up with
 * Base64's groups of three bytes, without the characters its neighbours change.
 */
export function base64Forms(text: string): string[] {
  const byteCount = utf8Bytes(text).length;
  return [0, 1, 2].flatMap((shift) => {
    const shifted = base64Unpadded("\0".repeat(shift) + text);
    return bothAlphabets(
      shifted.slice(Math.ceil((shift * 8) / 6), Math.floor(((shift + byteCount) * 8) / 6)),
    );
  });
}

/** A hash's bytes in unpadded Base64, from its hex. */
export function hexToBase64(hex: string): string[] {
  const bytes = (hex.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16));
  return bothAlphabets(btoa(String.fromCharCode(...bytes)).replace(/=+$/, ""));
}
