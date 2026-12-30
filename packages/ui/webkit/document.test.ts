import { expect, it } from "vitest";
import { open } from "./open.ts";

it("shows both versions when somebody saved first, and keeps the text", async () => {
  const page = await open("page=read");
  const field = page.getByRole("textbox", { name: "Bread", exact: true });
  await field.fill("Bake it slowly.");
  const save = page.getByRole("button", { name: "Save", exact: true }).first();
  await save.focus();
  await page.keyboard.press("Enter");
  await page.getByText("Sage saved another version first").waitFor();
  expect(await field.inputValue()).toBe("Bake it slowly.");
  await page.getByRole("region", { name: "The saved version" }).waitFor();
});

it("keeps the text when it cannot be saved", async () => {
  const page = await open("page=read");
  const field = page.getByRole("textbox", {
    name: "Bread that cannot be saved",
  });
  await field.fill("Bake it slowly.");
  await page
    .getByRole("button", { name: "Save", exact: true })
    .last()
    .press("Enter");
  await page.getByText("This was not saved").waitFor();
  expect(await field.inputValue()).toBe("Bake it slowly.");
});
