import { expect, it } from "vitest";
import { focused, open } from "./open.ts";

for (const [press, key] of [
  ["mouse", undefined],
  ["keyboard", "Enter"],
] as const) {
  it(`gives the focus back after a menu, ${press}`, async () => {
    const page = await open("page=controls");
    const more = page.getByRole("button", { name: "More", exact: true });
    if (key) await more.press(key);
    else await more.click();
    await page.getByRole("menu").waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached" });
    await expect.poll(() => focused(page)).toBe("More");
  });

  it(`gives the focus back after each layer, ${press}`, async () => {
    const page = await open("page=controls");
    for (const [name, role] of [
      ["Dialog", "dialog"],
      ["Question", "alertdialog"],
      ["Side panel", "dialog"],
    ] as const) {
      const button = page.getByRole("button", { name, exact: true });
      if (key) await button.press(key);
      else await button.click();
      const layer = page.getByRole(role);
      await layer.waitFor();
      for (let step = 0; step < 5; step++) {
        await page.keyboard.press("Tab");
        expect(
          await layer.evaluate((el) => el.contains(document.activeElement)),
        ).toBe(true);
      }
      await page.keyboard.press("Escape");
      await layer.waitFor({ state: "detached" });
      await expect.poll(() => focused(page)).toBe(name);
    }
  });
}

it("moves between tabs", async () => {
  const page = await open("page=controls");
  await page.getByRole("tab", { name: "Beds" }).click();
  await page.keyboard.press("ArrowRight");
  await page.getByText("Two spades.").waitFor();
  expect(await focused(page)).toBe("Tools");
});
