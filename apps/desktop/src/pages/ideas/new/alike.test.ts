import { expect, it } from "vitest";
import { idea } from "../../tickets/testing.ts";
import { alike } from "./alike.ts";

const ideas = [
  { ...idea(1), title: "Refunds overhaul" },
  { ...idea(2), title: "Bulk refunds from a CSV" },
  { ...idea(3), title: "Store credit" },
];

it.each([
  ["Refund many orders in bulk", "IDEA-2"],
  ["Credit for the store", "IDEA-3"],
  ["A new overhaul of refunds", "IDEA-1"],
  ["Faster checkout with saved cards", undefined],
  ["Make it better for users", undefined],
  ["", undefined],
])("finds for “%s” the idea %s", (title, number) => {
  expect(alike(title, ideas)?.number).toBe(number);
});
