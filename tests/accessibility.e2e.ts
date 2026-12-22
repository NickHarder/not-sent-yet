/** Every page of the built extension, checked by axe-core in light and dark. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ExtensionBrowser } from "./browser.ts";

/** axe-core's source, run in each of the extension's pages. */
const AXE_SOURCE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

let browser: ExtensionBrowser;

beforeAll(async () => {
  browser = await ExtensionBrowser.open();
});

afterAll(async () => {
  await browser.context.close();
});

describe("Not Sent Yet's pages, for accessibility", () => {
  it.each(["popup.html", "settings.html", "welcome.html", "privacy.html"])(
    "%s has no axe violations in light and dark",
    async (pageName) => {
      for (const colorScheme of ["light", "dark"] as const) {
        const page = await browser.context.newPage();
        await page.emulateMedia({ colorScheme });
        await page.goto(browser.extensionAddress(pageName));
        await page.waitForTimeout(300);
        await page.evaluate(AXE_SOURCE);
        const violations = await page.evaluate(async () => {
          const result = await (
            window as unknown as {
              axe: {
                run: () => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
              };
            }
          ).axe.run();
          return result.violations.map(
            (violation) =>
              `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
          );
        });
        expect(violations, `${pageName} in ${colorScheme}`).toEqual([]);
        await page.close();
      }
    },
  );
});
