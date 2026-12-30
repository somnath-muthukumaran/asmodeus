import { expect, it } from "vitest";
import { focused, open } from "./open.ts";

for (const theme of ["light", "dark"]) {
  it(`fits the smallest window with large text, ${theme}`, async () => {
    const page = await open(`page=work&size=large&theme=${theme}`);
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

for (const press of ["mouse", "keyboard"] as const) {
  it(`answers a decision and keeps the focus on the card, ${press}`, async () => {
    const page = await open("page=work");
    const card = page.getByRole("article").first();
    const yes = card.getByRole("button", { name: "Plant them" });
    if (press === "mouse") await yes.click();
    else await yes.press("Enter");
    await card.getByText("The beans are in.").waitFor();
    await expect.poll(() => focused(page)).toContain("The beans are in.");
  });

  it(`gives the focus back after the further answers, ${press}`, async () => {
    const page = await open("page=work");
    const more = page
      .getByRole("article")
      .first()
      .getByRole("button", { name: "More" });
    if (press === "mouse") await more.click();
    else await more.press("Enter");
    await page.getByRole("menu").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached" });
    await expect.poll(() => focused(page)).toBe("More");
  });
}

it("folds the details of a log line with the keyboard", async () => {
  const page = await open("page=work");
  const summary = page.locator("summary").first();
  await summary.press("Enter");
  await page.locator("details[open] pre").first().waitFor();
});

it("keeps everything of a card with long words inside it", async () => {
  const page = await open("page=work&size=large");
  const card = page
    .locator("section")
    .filter({
      has: page.getByRole("heading", { name: "Decision, long words" }),
    })
    .getByRole("article");
  const out = await card.evaluate((root) => {
    const edge = root.getBoundingClientRect();
    return [...root.querySelectorAll("*")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.right > edge.right + 1 || box.left < edge.left - 1;
      })
      .map((element) => element.outerHTML.slice(0, 80));
  });
  expect(out).toEqual([]);
});

it("shows the names of the columns only where there is room", async () => {
  const page = await open("page=work");
  const list = page.getByRole("list", { name: "Checks that open" });
  const names = list.locator("li[aria-hidden]");
  for (const [width, shown] of [
    ["44rem", true],
    ["26rem", false],
  ] as const) {
    await list.evaluate((el, width) => {
      (el as HTMLElement).style.width = width;
    }, width);
    await expect.poll(() => names.isVisible()).toBe(shown);
  }
});
