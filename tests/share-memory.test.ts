// @vitest-environment happy-dom
/** Sharing typed memory only with direct child frames before their page scripts run. */
import { describe, expect, it, vi } from "vitest";
import type { TypedMemoryReader } from "../src/core/hold-rules.ts";
import { SHARE_EVENT, sharedMemories, shareMemory } from "../src/page/share-memory.ts";

/** A minimal reader stub for verifying memory-sharing handshakes. */
function stubReader(): TypedMemoryReader {
  return {
    isHolding: true,
    isHoldingPassword: false,
    findIn: () => null,
  };
}

/** Build a host window and one or more child frames backed by real DOM documents. */
function createHostWithChildFrames(childCount: number): {
  hostWindow: Window;
  childFrames: Window[];
} {
  const hostDocument = document.implementation.createHTMLDocument("host");
  const childFrames: Window[] = [];
  const hostWindow = {
    document: hostDocument,
    frames: childFrames,
  } as unknown as Window;
  Object.defineProperty(hostWindow, "parent", { value: hostWindow });
  for (let index = 0; index < childCount; index += 1) {
    const childDocument = document.implementation.createHTMLDocument(`child-${index}`);
    const childFrame = {
      document: childDocument,
      parent: hostWindow,
      frames: [],
    } as unknown as Window;
    childFrames.push(childFrame);
  }
  return { hostWindow, childFrames };
}

describe("shareMemory and sharedMemories", () => {
  it("rejects callers in the same window using legacy or structured share events", () => {
    const reader = stubReader();
    const { hostWindow } = createHostWithChildFrames(0);
    shareMemory(reader, hostWindow);

    const legacyReceive = vi.fn();
    hostWindow.document.dispatchEvent(new CustomEvent(SHARE_EVENT, { detail: legacyReceive }));
    expect(legacyReceive).not.toHaveBeenCalled();

    const sameWindowReceive = vi.fn();
    hostWindow.document.dispatchEvent(
      new CustomEvent(SHARE_EVENT, { detail: { frame: hostWindow, receive: sameWindowReceive } }),
    );
    expect(sameWindowReceive).not.toHaveBeenCalled();

    expect(sharedMemories(hostWindow)).toEqual([]);
  });

  it("delivers the reader once to a direct child frame before any scripts run", () => {
    const reader = stubReader();
    const { hostWindow, childFrames } = createHostWithChildFrames(2);
    const [firstChild, secondChild] = childFrames;
    if (firstChild === undefined || secondChild === undefined) {
      throw new Error("expected two child frames");
    }
    shareMemory(reader, hostWindow);

    const observer = vi.fn();
    hostWindow.document.addEventListener(SHARE_EVENT, observer);

    // First request from direct child with zero scripts succeeds.
    expect(firstChild.document.scripts.length).toBe(0);
    expect(sharedMemories(firstChild)).toEqual([reader]);
    // Accepted share event must not propagate to page listeners.
    expect(observer).not.toHaveBeenCalled();

    // Second request from the same child frame is rejected.
    expect(sharedMemories(firstChild)).toEqual([]);

    // Request from a child frame after a script exists in its document is rejected.
    const script = secondChild.document.createElement("script");
    secondChild.document.head.appendChild(script);
    expect(secondChild.document.scripts.length).toBeGreaterThan(0);
    expect(sharedMemories(secondChild)).toEqual([]);

    // Request claiming an unrelated window not in hostWindow.frames is rejected.
    const impostorDocument = document.implementation.createHTMLDocument("impostor");
    const impostorFrame = {
      document: impostorDocument,
      parent: hostWindow,
      frames: [],
    } as unknown as Window;
    expect(sharedMemories(impostorFrame)).toEqual([]);
  });
});
