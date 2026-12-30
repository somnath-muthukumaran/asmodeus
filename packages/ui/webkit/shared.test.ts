import { expect, it } from "vitest";
import { open } from "./open.ts";

for (const size of ["small", "default", "large"]) {
  it(`never breaks a name because of the note beside it, ${size}`, async () => {
    const page = await open(`page=shared&size=${size}`);
    await page
      .getByRole("button", { name: "With long notes" })
      .press("Enter", { delay: 50 });
    const menu = page.getByRole("dialog", { name: "Watering" });
    for (const [name, start] of [
      ["Can", "You walk"],
      ["Sprinkler", "Runs every"],
    ] as const) {
      const label = await menu.getByText(name, { exact: true }).boundingBox();
      const note = await menu.getByText(start).boundingBox();
      if (!label || !note) throw new Error("not shown");
      // One line, and the note begins below it.
      expect(label.height).toBeLessThan(30);
      expect(note.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
    }
  });
}

it("keeps a short note beside the name", async () => {
  const page = await open("page=shared");
  await page
    .getByRole("button", { name: /^Few:/ })
    .press("Enter", { delay: 50 });
  const entry = page
    .getByRole("dialog", { name: "Owner of BED-2" })
    .getByRole("button", { name: /Ben Okoro/ });
  const name = await entry.getByText("Ben Okoro").boundingBox();
  const note = await entry.getByText("Gardener").boundingBox();
  if (!name || !note) throw new Error("not shown");
  expect(Math.abs(note.y - name.y)).toBeLessThan(10);
});
