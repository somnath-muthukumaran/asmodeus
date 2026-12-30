import { expect, it } from "vitest";
import { focused, open } from "./open.ts";

it("scrolls long code and long lines with the keyboard", async () => {
  const page = await open("page=read");
  for (const scroller of [
    page.getByRole("region", { name: "kitchen/ferment.js" }).locator("pre"),
    page.getByRole("region", { name: "kitchen/soup.txt" }),
  ]) {
    await scroller.focus();
    // Held for a moment, as a finger does: a shorter press scrolls nothing.
    await page.keyboard.press("ArrowRight", { delay: 100 });
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
  }
});

for (const [how, key] of [
  ["mouse", undefined],
  ["keyboard", "Enter"],
] as const) {
  it(`opens a fold and comments on a line, ${how}`, async () => {
    const page = await open("page=read");
    const soup = page.getByRole("region", { name: "kitchen/soup.txt" });
    const fold = soup.getByRole("button", { name: "Show 2 unchanged lines" });
    if (key) await fold.press(key);
    else await fold.click();
    await expect.poll(() => focused(page)).toBe("Comment on line 1");
    const line = soup.getByRole("button", { name: "Comment on line 3" });
    if (key) await line.press(key);
    else await line.click();
    await soup.getByText("Why?").waitFor();
  });

  it(`answers and resolves a comment, ${how}`, async () => {
    const page = await open("page=read");
    const comment = page.getByRole("article", {
      name: "Sage Miller, 2 days ago",
    });
    const field = comment.getByRole("textbox", { name: "Reply" });
    await field.fill("Rock salt");
    await field.press("Enter");
    await comment.getByText("Rock salt").waitFor();
    const resolve = comment.getByRole("button", { name: "Resolve" });
    if (key) await resolve.press(key);
    else await resolve.click();
    await comment.getByText("Resolved").waitFor();
  });
}

it("is one tab stop with arrows between the lines", async () => {
  const page = await open("page=read");
  const soup = page.getByRole("region", { name: "kitchen/soup.txt" });
  expect(await soup.locator('button[tabindex="0"]').count()).toBe(1);
  await soup.getByRole("button", { name: "Show 2 unchanged lines" }).focus();
  for (const [key, name] of [
    ["ArrowDown", "Comment on line 3"],
    ["ArrowDown", "Comment on removed line 4"],
    ["End", "Show 1 unchanged line"],
    ["Home", "Show 2 unchanged lines"],
  ] as const) {
    await page.keyboard.press(key);
    await expect.poll(() => focused(page)).toBe(name);
  }
  await page.keyboard.press("Enter");
  await expect.poll(() => focused(page)).toBe("Comment on line 1");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => focused(page)).toBe("Comment on line 2");
  expect(await soup.locator('button[tabindex="0"]').count()).toBe(1);

  await soup.getByRole("button", { name: "Comment on line 3" }).press("Enter");
  const field = soup.getByRole("textbox", { name: "Answer the line" });
  await field.focus();
  for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
    await page.keyboard.press(key);
  }
  expect(await field.evaluate((el) => el === document.activeElement)).toBe(
    true,
  );
});

for (const theme of ["light", "dark"]) {
  it(`fits the smallest window, ${theme}`, async () => {
    const page = await open(`page=read&size=large&theme=${theme}`);
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("main section, main section > *")]
        .filter(
          (el) =>
            el.clientWidth > 1 &&
            el.scrollWidth > el.clientWidth + 1 &&
            getComputedStyle(el).overflowX === "visible",
        )
        .map((el) => `${el.tagName} ${el.textContent?.slice(0, 40)}`),
    );
    expect(wide).toEqual([]);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}
