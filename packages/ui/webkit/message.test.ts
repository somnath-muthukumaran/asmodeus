import type { Page } from "playwright";
import { expect, it } from "vitest";
import { open } from "./open.ts";

/** The buttons that can be seen, and whether the message lies over one. */
const look = (page: Page) =>
  page.evaluate(() => {
    const toast = document.querySelector("ol > li") as HTMLElement;
    const message = toast.getBoundingClientRect();
    let seen = 0;
    const covered: string[] = [];
    for (const button of document.querySelectorAll("button")) {
      if (toast.contains(button)) continue;
      let { top, bottom, left, right } = button.getBoundingClientRect();
      // What a scrolling box cuts off cannot be covered.
      for (let up = button.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowY === "visible") continue;
        const box = up.getBoundingClientRect();
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (bottom <= top || right <= left) continue;
      seen++;
      const over =
        top < message.bottom &&
        bottom > message.top &&
        left < message.right &&
        right > message.left;
      if (over) covered.push(button.textContent ?? "");
    }
    return { covered, seen, height: message.height };
  });

const room = (page: Page) =>
  page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--message-room"),
  );

for (const size of ["small", "default", "large"]) {
  it(`covers no button, also not the fixed answers, ${size}`, async () => {
    const page = await open(`page=message&size=${size}`);
    await expect.poll(() => room(page)).not.toBe("");
    const { covered, seen, height } = await look(page);
    // Several lines.
    expect(height).toBeGreaterThan(60);
    expect(seen).toBeGreaterThan(5);
    expect(covered).toEqual([]);
  });
}

for (const [opens, inside] of [
  ["Open a dialog", "Keep the plan"],
  ["Open a panel", "Keep the plan"],
  ["Open a window", "Continue"],
] as const) {
  it(`covers no button: ${opens.toLowerCase()}`, async () => {
    const page = await open("page=message&size=large");
    await expect.poll(() => room(page)).not.toBe("");
    await page.getByRole("button", { name: opens }).press("Enter");
    await page.getByRole("button", { name: inside }).waitFor();
    expect((await look(page)).covered).toEqual([]);
  });
}

it("leaves no room behind, after F8 and Dismiss", async () => {
  const page = await open("page=message");
  await expect.poll(() => room(page)).not.toBe("");
  const height = () =>
    page
      .getByRole("article")
      .evaluate(
        (card) => card.parentElement?.getBoundingClientRect().height ?? 0,
      );
  expect(await height()).toBeLessThan(700);
  await page.keyboard.press("F8");
  await page.getByRole("button", { name: "Dismiss" }).press("Enter");
  await expect.poll(() => room(page)).toBe("");
  expect(await height()).toBe(760);
});
