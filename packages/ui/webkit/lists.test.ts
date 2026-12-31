import { expect, it } from "vitest";
import { focused, open } from "./open.ts";

it("moves through the row list, opens with mouse and keyboard", async () => {
  const page = await open("page=lists");
  const list = page.getByRole("group", { name: "Garden jobs" });
  const opened = page.getByRole("status").filter({ hasText: "Opened" });
  // A press anywhere on the row opens it.
  const row = list.getByRole("listitem").filter({ hasText: "Mend the long" });
  await row.click({ position: { x: 600, y: 10 } });
  await opened.filter({ hasText: "Opened hose" }).waitFor();
  // The open row is marked, and says so.
  await list
    .locator("li:has([aria-current=true])")
    .filter({
      hasText: "Mend the long",
    })
    .waitFor();
  // What is inside a row keeps its own press.
  await list.getByRole("button", { name: "Ask for help" }).click();
  expect(await opened.textContent()).toBe("Opened hose");

  await list.getByRole("button", { name: /Raise the north beds/ }).focus();
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toContain("Mend the long hose");
  await page.keyboard.press("End");
  expect(await focused(page)).toContain("G-14");
  await page.keyboard.press("Enter");
  await opened.filter({ hasText: "Opened long" }).waitFor();
});

it("folds a group and passes over it", async () => {
  const page = await open("page=lists");
  const list = page.getByRole("group", { name: "Garden jobs" });
  const autumn = list.getByRole("button", { name: "Autumn work" });
  expect(await autumn.getAttribute("aria-expanded")).toBe("false");
  await autumn.press("Enter");
  await list.getByRole("button", { name: "Rake the leaves" }).waitFor();
});

it("reaches the last of 500 rows", async () => {
  const page = await open("page=lists");
  const list = page.getByRole("group", { name: "Seed packets" });
  await list.getByRole("button", { name: /Seed packet number 1$/ }).focus();
  await page.keyboard.press("End");
  const last = list.getByRole("button", { name: /Seed packet number 500$/ });
  expect(await focused(page)).toContain("Seed packet number 500");
  await expect
    .poll(() =>
      last.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.innerHeight;
      }),
    )
    .toBe(true);
  await page.keyboard.press("ArrowUp");
  expect(await focused(page)).toContain("Seed packet number 499");
});

it("moves over the board and scrolls inside it", async () => {
  const page = await open("page=lists");
  const board = page.getByRole("group", { name: "Garden plans", exact: true });
  await board.getByRole("button", { name: "A spiral bed for herbs" }).focus();
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toBe("A small pond for frogs");
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toBe("Hole for tree 1");
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toBe("Paint the bench");
  expect(await board.evaluate((element) => element.scrollLeft)).toBeGreaterThan(
    0,
  );
  await page.keyboard.press("Enter");
  await page.getByText("Opened bench").waitFor();
  await board.getByRole("button", { name: "Look into it" }).click();
  await page.getByText("Opened bench").waitFor();
});

it("walks the tree", async () => {
  const page = await open("page=lists");
  const tree = page.getByRole("tree", { name: "Places" });
  await tree.getByRole("treeitem", { name: /^Leeks/ }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await tree
    .getByRole("treeitem", { name: /^Leeks/ })
    .waitFor({ state: "detached" });
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const bean = tree.getByRole("treeitem", { name: /^Leeks/ });
  expect(await bean.getAttribute("aria-current")).toBe("page");
  await tree.getByText("Shed").click();
  expect(await focused(page)).toContain("Shed");
});

it("scrolls a comparison with the keyboard, head and names stay", async () => {
  const page = await open("page=lists&size=large");
  const region = page.getByRole("region", { name: "Planters side by side" });
  const name = region.getByRole("rowheader", { name: "Water in summer" });
  await region.scrollIntoViewIfNeeded();
  const before = (await name.boundingBox())?.x;
  await region.focus();
  // Held for a moment, as a finger does: a shorter press may scroll nothing.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("ArrowRight", { delay: 100 });
  }
  await expect
    .poll(() => region.evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
  expect((await name.boundingBox())?.x).toBe(before);
});

it("keeps the focus in filters and load more", async () => {
  const page = await open("page=lists");
  const filters = page.getByRole("group", { name: "Filters to change" });
  const second = filters.nth(1);
  await second.getByRole("button", { name: "Remove filter 1" }).press("Enter");
  await expect.poll(() => focused(page)).toBe("Remove filter 1");
  await page.keyboard.press("Enter");
  await expect.poll(() => focused(page)).toBe("Add filter");
  await second.getByRole("button", { name: "Add filter" }).click();
  await second.getByRole("combobox", { name: "Value 1" }).selectOption("south");

  const more = page.getByRole("button", { name: "Load more" });
  await more.press("Enter");
  await page.getByText("35 of 60 shown").first().waitFor();
  expect(await focused(page)).toBe("Load more");
  await page.keyboard.press("Enter");
  await page.getByText("60 of 60 shown").waitFor();
  await expect.poll(() => focused(page)).toBe("60 of 60 shown");
});

for (const theme of ["light", "dark"]) {
  it(`does not scroll the page sideways, ${theme}`, async () => {
    const page = await open(`page=lists&size=large&theme=${theme}`);
    const wide = await page.evaluate(() => {
      const found = [...document.querySelectorAll("main > section")]
        .filter((part) => part.scrollWidth > part.clientWidth)
        .map((part) => part.querySelector("h2")?.textContent);
      const root = document.documentElement;
      if (root.scrollWidth > root.clientWidth) found.push("page");
      return found;
    });
    expect(wide).toEqual([]);
  });
}

it("shows a drawn screen with its styles, runs nothing, and edits a text in it", async () => {
  const page = await open("page=lists");
  const shed = page.getByRole("region", { name: "The shed" });
  const button = shed.getByRole("button", { name: "The shed" });
  await button.waitFor();
  const inside = await shed.locator("iframe").evaluate((element) => {
    const inner = (element as HTMLIFrameElement).contentDocument;
    const read = (name: string) => {
      const one = inner?.querySelector(name);
      return one && inner?.defaultView?.getComputedStyle(one);
    };
    return [
      read("b")?.color,
      read("h1")?.letterSpacing,
      inner?.querySelector("script"),
    ];
  });
  expect(inside).toEqual(["rgb(200, 0, 0)", "4px", null]);
  await button.focus();
  await page.keyboard.press("Enter");
  await shed.getByRole("button", { name: "Edit text" }).press("Enter");
  await shed.getByRole("textbox").fill("The barn");
  await page.keyboard.press("Enter");
  await shed.getByRole("button", { name: "The barn" }).waitFor();
  await shed.getByRole("button", { name: "daily, Changed" }).waitFor();
});
