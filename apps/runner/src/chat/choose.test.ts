import { expect, test } from "vitest";
import { choose, onThisComputer } from "./choose.ts";

const answer = {
  name: "Notes",
  understood: "Keeps short notes in the terminal.",
  technology: "Go",
  why: "It is one file that runs everywhere.",
  named: false,
  starter: false,
  kind: "command",
  needs: ["go"],
};
const said = (change: object = {}) => JSON.stringify({ ...answer, ...change });
const good = (change: object = {}) => {
  const found = choose(said(change), false);
  if (!("technology" in found)) throw new Error(JSON.stringify(found));
  return found;
};
const here = { node: { version: "22.20.0" }, go: { version: "1.27" } };

test("a suggestion is read, also between other words", () => {
  expect(choose(`Here: ${said()} Done.`, false)).toEqual(answer);
});

test("the starter always has its own technology and needs", () => {
  expect(
    good({
      starter: true,
      technology: "NextJS and Postgres",
      kind: "command",
      needs: [],
    }),
  ).toMatchObject({
    technology: "Next.js with PostgreSQL",
    kind: "opens",
    needs: ["node", "docker"],
  });
});

test.each([
  ["no JSON", "Use Go."],
  ["nothing", "null"],
  ["no reason", said({ why: " " })],
  ["a long reason", said({ why: "a".repeat(501) })],
  ["another kind", said({ kind: "phone" })],
  ["no list", said({ needs: "go" })],
  ["the starter for another technology", said({ starter: true })],
  ["three questions", JSON.stringify({ questions: ["a", "b", "c"] })],
  ["no question", JSON.stringify({ questions: [] })],
])("%s is not taken", (_, text) => {
  expect(choose(text, false)).toHaveProperty("wrong");
});

test("it asks once, with at most two questions", () => {
  const text = JSON.stringify({ questions: ["Who uses it?", "On a phone?"] });
  expect(choose(text, false)).toEqual({
    questions: ["Who uses it?", "On a phone?"],
  });
  expect(choose(text, true)).toHaveProperty("wrong");
});

test("what this computer lacks is said before the yes", async () => {
  const on = (change: object, computer: object = here) =>
    onThisComputer(good(change), process.env, computer);
  expect((await on({})).missing).toEqual([]);
  expect((await on({}, {})).missing).toMatchObject([{ name: "Go" }]);
  // The starter needs a newer Node than another product.
  const old = { node: { version: "20.1.0" } };
  expect((await on({ needs: ["Node.js 20", "npm"] }, old)).missing).toEqual([]);
  expect(
    (await on({ starter: true, technology: "Next.js" }, old)).missing.map(
      (one) => one.name,
    ),
  ).toEqual(["Node.js 22.18", "Docker"]);
});

test("what nobody can run or look for here is refused in plain words", async () => {
  const phone = await onThisComputer(
    good({ kind: "other", technology: "Flutter" }),
    process.env,
    here,
  );
  expect(phone.cannot).toContain("cannot show or run “Flutter”");
  const strange = await onThisComputer(
    good({ needs: ["go", "git", "Unity"] }),
    process.env,
    here,
  );
  expect(strange.cannot).toContain("needs Unity");
});
