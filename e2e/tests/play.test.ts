import { expect, test } from "../fixtures.ts";
import { play } from "../play.ts";

for (const alone of [false, true])
  test(`recorded runs move the sample on${alone ? ", alone" : ""}`, async ({
    as,
    alone: byOneself,
  }) => {
    const app = alone ? await byOneself() : await as("priya");
    const read = async (path: string) => {
      const response = await fetch(new URL(path, app.url), {
        headers: { Authorization: `Bearer ${app.session}` },
      });
      return response.json();
    };
    const waiting = async () =>
      ((await read("/counts")) as { decisions: number }).decisions;
    const before = await waiting();
    expect(await play(app)).toEqual(["prd", "prd Second reader"]);
    // Both wrote and read: now a person is asked if this is what is wanted.
    expect(await waiting()).toBe(before + 1);
    expect(await play(app)).toEqual([]);
  });
