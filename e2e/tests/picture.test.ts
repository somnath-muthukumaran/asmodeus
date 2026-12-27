import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compare } from "../compare.ts";
import { expect, test } from "../fixtures.ts";

test("a picture is laid beside the wanted one", async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), "asmodeus-picture-"));
  try {
    const options = { from: folder, into: folder };
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setContent("<body style='background:white'>one");
    expect(await compare(page, "none", options)).toBeUndefined();
    await page.screenshot({ path: join(folder, "page.png"), scale: "css" });
    expect(await compare(page, "page", { ...options, most: 0 })).toBe(0);
    await page.setContent("<body style='background:black'>two");
    expect(await compare(page, "page", options)).toBeGreaterThan(0.9);
    await expect(
      compare(page, "page", { ...options, most: 0.1 }),
    ).rejects.toThrow();
    const browser = page.context().browser()?.browserType().name();
    for (const file of [`page-${browser}.html`, `page-${browser}-diff.html`])
      expect(existsSync(join(folder, file))).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the tickets list, for a person to look at", async ({ as }) => {
  const { page } = await as("kavya");
  await compare(page, "tickets-list");
});
