import { type App, expect, test } from "../fixtures.ts";
import { names } from "../programs.ts";

/** Asks the server from the page, as the page does. */
const me = ({ page, url, session }: App) =>
  page.evaluate(
    async ([address, secret]) => {
      const response = await fetch(`${address}/me`, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      return (await response.json()) as {
        alone: boolean;
        person: { name: string };
      };
    },
    [url, session] as const,
  );

for (const name of names)
  test(`the app opens for ${name}`, async ({ as }) => {
    const app = await as(name);
    await expect(app.page).toHaveTitle("Asmodeus");
    const answer = await me(app);
    expect(answer.person.name.toLowerCase()).toBe(name);
    expect(answer.alone).toBe(false);
  });

test("the app opens for a person who works alone", async ({ alone }) => {
  const app = await alone();
  await expect(app.page).toHaveTitle("Asmodeus");
  const answer = await me(app);
  expect(answer.person.name).toBe("Niklaus");
  expect(answer.alone).toBe(true);
});
