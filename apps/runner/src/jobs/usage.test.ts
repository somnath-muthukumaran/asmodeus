import { expect, it } from "vitest";
import { together } from "./worker.ts";

const one = {
  provider: "claude",
  model: "made-up",
  size: "standard" as const,
  input: 10,
  output: 5,
  coveredByPlan: false,
};

it("adds up the chats of a delivery", () => {
  const paid = { ...one, usd: 0.5, howKnown: "reported" as const };
  expect(together([paid, paid])).toEqual([
    { ...one, input: 20, output: 10, usd: 1, howKnown: "reported" },
  ]);
});

it("names no amount when a part of it is not known", () => {
  const paid = { ...one, usd: 0.5, howKnown: "reported" as const };
  const open = { ...one, howKnown: "not_known" as const };
  for (const all of [
    [paid, open],
    [open, paid],
  ])
    expect(together(all)).toEqual([
      { ...one, input: 20, output: 10, howKnown: "not_known" },
    ]);
});
