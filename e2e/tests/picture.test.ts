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
    const body = page.locator("body");
    expect(await compare(page, "none", body, options)).toBeUndefined();
    await page.screenshot({ path: join(folder, "page.png"), scale: "css" });
    expect(await compare(page, "page", body, { ...options, most: 0 })).toBe(0);
    await page.setContent("<body style='background:black'>two");
    expect(await compare(page, "page", body, options)).toBeGreaterThan(0.9);
    await expect(
      compare(page, "page", body, { ...options, most: 0.1 }),
    ).rejects.toThrow();
    const browser = page.context().browser()?.browserType().name();
    for (const file of [`page-${browser}.html`, `page-${browser}-diff.html`])
      expect(existsSync(join(folder, file))).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a picture waits for the content, and fails without it", async ({
  page,
}) => {
  const folder = mkdtempSync(join(tmpdir(), "asmodeus-picture-"));
  try {
    const options = { from: folder, into: folder };
    const list = page.getByRole("list");
    const slow = (then: string) =>
      page.setContent(
        `<p>Loading…</p><script>setTimeout(() => { document.body.innerHTML = "${then}"; }, 700)</script>`,
      );
    await slow("<ul><li>one</li></ul>");
    await compare(page, "page", list, options);
    await expect(page.getByText("one")).toBeVisible();

    const short = { ...options, patience: 300 };
    for (const [body, reason] of [
      ["<p>Loading…</p>", /the content of/],
      ["<ul><li>one</li></ul><p>Loading…</p>", /Loading…/],
      ["<ul><li>one</li></ul><p>This page is not built yet.</p>", /not built/],
    ] as const) {
      await page.setContent(body);
      await expect(compare(page, "page", list, short)).rejects.toThrow(reason);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
