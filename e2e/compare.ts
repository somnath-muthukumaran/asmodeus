// Lays a picture of a page beside the one it should look like, for a person to
// look at. The wanted pictures are not everywhere; without them nothing is done.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "playwright/test";

const wanted = join(import.meta.dirname, "../plan/context/design/screens");
export const results = join(import.meta.dirname, "results");

/**
 * Waits until the page shows `content`, and fails when it does not come or when
 * something is still loading: a picture of a page that waits says nothing.
 *
 * Writes `<name>-<browser>.html` with both pictures side by side, and
 * `<name>-<browser>-diff.html` with the differences, into results/. Returns the
 * share of pixels that differ, or nothing when there is no picture to compare
 * with. It only fails when `most` is given and the share is higher.
 */
export async function compare(
  page: Page,
  name: string,
  content: Locator,
  options: {
    most?: number;
    from?: string;
    into?: string;
    /** Milliseconds to wait for the content. */
    patience?: number;
  } = {},
) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const timeout = options.patience ?? 15_000;
  await expect(content.first(), `the content of “${name}”`).toBeVisible({
    timeout,
  });
  for (const word of ["Loading…", "This page is not built yet."])
    await expect(page.getByText(word), `“${word}” on “${name}”`).toHaveCount(
      0,
      { timeout },
    );
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const file = join(options.from ?? wanted, `${name}.png`);
  if (!existsSync(file)) {
    console.log(`Skipped the picture “${name}”: there is nothing to compare.`);
    return undefined;
  }
  const got = await page.screenshot({ scale: "css", animations: "disabled" });
  const url = (png: Buffer) =>
    `data:image/png;base64,${png.toString("base64")}`;
  const [left, right] = [url(readFileSync(file)), url(got)];
  // The browser counts, so that nothing is needed to read pictures.
  const other = await page.context().newPage();
  const { share, diff } = await other.evaluate(
    async ([a, b]) => {
      const load = async (source: string) => {
        const image = new Image();
        image.src = source;
        await image.decode();
        return image;
      };
      const [first, second] = [await load(a), await load(b)];
      const width = Math.max(first.width, second.width);
      const height = Math.max(first.height, second.height);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const draw = canvas.getContext("2d", { willReadFrequently: true });
      if (!draw) throw new Error("There is no canvas.");
      const pixels = (image: HTMLImageElement) => {
        draw.clearRect(0, 0, width, height);
        draw.drawImage(image, 0, 0);
        return draw.getImageData(0, 0, width, height);
      };
      const before = pixels(first);
      const after = pixels(second);
      let differ = 0;
      for (let i = 0; i < before.data.length; i += 4) {
        const same = [0, 1, 2, 3].every(
          (c) =>
            Math.abs((before.data[i + c] ?? 0) - (after.data[i + c] ?? 0)) < 16,
        );
        if (!same) differ++;
        // What is the same fades, what differs is red.
        const faded = 192 + (after.data[i] ?? 0) / 4;
        after.data.set(same ? [faded, faded, faded, 255] : [220, 0, 0, 255], i);
      }
      draw.putImageData(after, 0, 0);
      return { share: differ / (width * height), diff: canvas.toDataURL() };
    },
    [left, right] as const,
  );
  await other.close();

  const into = options.into ?? results;
  mkdirSync(into, { recursive: true });
  const at = `${name}-${page.context().browser()?.browserType().name()}`;
  const percent = `${(share * 100).toFixed(1)}% of the pixels differ`;
  const html = (body: string) =>
    `<!doctype html><meta charset="utf-8"><title>${at}</title><body style="margin:0;font:14px sans-serif"><p>${at}: ${percent}</p>${body}`;
  writeFileSync(
    join(into, `${at}.html`),
    html(
      `<div style="display:flex;gap:8px"><img style="width:50%" alt="wanted" src="${left}"><img style="width:50%" alt="got" src="${right}"></div>`,
    ),
  );
  writeFileSync(
    join(into, `${at}-diff.html`),
    html(`<img style="width:100%" alt="differences" src="${diff}">`),
  );
  console.log(`Picture “${at}”: ${percent}.`);
  if (options.most !== undefined)
    expect(share, `picture ${at}`).toBeLessThanOrEqual(options.most);
  return share;
}
