import type { RunPart, RunRecipe } from "@asmodeus/contracts";
import { expect, test } from "vitest";
import { neededParts } from "./choose.ts";

const part = (id: string, ...needs: string[]): RunPart => ({
  repositoryId: id,
  kind: "opens",
  start: "go",
  settings: [],
  ...(needs.length
    ? { needs: needs.map((one) => ({ repositoryId: one, setting: "A" })) }
    : {}),
});
const ids = (recipe: RunRecipe) => recipe.parts.map((one) => one.repositoryId);
const calls = (from: string, to: string) => ({
  fromRepositoryId: from,
  toRepositoryId: to,
});

test("starts of thirty services what the ticket needs", () => {
  const many = Array.from({ length: 26 }, (_, i) => part(`other${i}`));
  const recipe = {
    parts: [
      ...many,
      part("tax"),
      part("billing", "tax"),
      part("mail"),
      part("web", "billing"),
    ],
  };
  expect(
    ids(neededParts(recipe, ["billing"], [calls("mail", "billing")])),
  ).toEqual(["tax", "billing", "mail", "web"]);
  // The one that is opened is there, also when nothing leads to it.
  expect(ids(neededParts(recipe, ["other3"]))).toEqual([
    "other3",
    "tax",
    "billing",
    "web",
  ]);
});

test("follows a circle once, and starts all when there is no map", () => {
  const circle = { parts: [part("c"), part("a", "b"), part("b", "a")] };
  expect(ids(neededParts(circle, ["a"]))).toEqual(["a", "b"]);
  const plain = { parts: [part("a"), part("b")] };
  expect(neededParts(plain, ["a"])).toBe(plain);
});
