import { expect, it } from "vitest";
import { focused, open } from "./open.ts";

for (const theme of ["light", "dark"]) {
  it(`fits the smallest window with large text, ${theme}`, async () => {
    const page = await open(`page=talk&size=large&theme=${theme}`);
    const wide = await page.evaluate(() => {
      const root = document.documentElement;
      const parts = [...document.querySelectorAll("section, article")].filter(
        (part) => part.scrollWidth > part.clientWidth + 1,
      );
      return [
        ...(root.scrollWidth > root.clientWidth ? ["page"] : []),
        ...parts.map((part) => part.querySelector("h2, h3")?.textContent),
      ];
    });
    expect(wide).toEqual([]);
  });
}

const box = async () => {
  const page = await open("page=talk");
  const field = page.getByRole("textbox", { name: "Message", exact: true });
  const wrap = page.locator("section").filter({ has: field });
  return { page, field, wrap };
};

it("sends with Enter, breaks a line with Shift and Enter, and stops", async () => {
  const { page, field, wrap } = await box();
  await field.click();
  await page.keyboard.type("one");
  const low = (await field.boundingBox())?.height ?? 0;
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("two");
  expect((await field.boundingBox())?.height).toBeGreaterThan(low);
  await page.keyboard.press("Enter");
  await expect.poll(() => field.inputValue()).toBe("");
  await wrap.getByRole("button", { name: "Stop" }).click();
  await wrap.getByRole("button", { name: "Send" }).waitFor();
  expect(await field.evaluate((el) => el === document.activeElement)).toBe(
    true,
  );
});

it("adds a file and gives the focus back after removing it", async () => {
  const { page, field, wrap } = await box();
  const chooser = page.waitForEvent("filechooser");
  await wrap.getByRole("button", { name: "Attach" }).click();
  await page.getByRole("button", { name: "File or screenshot" }).click();
  await (await chooser).setFiles({
    name: "list.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("eggs"),
  });
  await wrap.getByRole("button", { name: "Remove list.txt" }).press("Enter");
  await expect
    .poll(() => field.evaluate((el) => el === document.activeElement))
    .toBe(true);
});

it("takes a wish with the keyboard", async () => {
  const page = await open("page=talk");
  const card = page.getByRole("article", { name: /pumpkins/ });
  await card.getByRole("radio", { name: "Whole meal" }).focus();
  // Held for a moment, as a finger does: the choice follows the focus.
  await page.keyboard.press("ArrowRight", { delay: 50 });
  await expect
    .poll(() =>
      card
        .getByRole("radio", { name: "Only the list" })
        .getAttribute("aria-checked"),
    )
    .toBe("true");
  await card.getByRole("button", { name: "Cook it" }).press("Enter");
  await card.getByText("Started").waitFor();
  await expect.poll(() => focused(page)).toContain("Started");
});
