import { expect, test } from "vitest";
import { check, read } from "./read.ts";

const wish = {
  kind: "idea",
  understood: "A week plan",
  risks: [],
  sure: false,
};
const said = (...wishes: object[]) => JSON.stringify({ wishes });

test("reads the wishes, and leaves out what is not asked for", () => {
  const answer = `Here: ${said({ ...wish, more: 1, question: "" })} Done.`;
  expect(read(answer)).toEqual([{ ...wish, urgent: false }]);
  expect(
    read(said({ ...wish, urgent: true, question: "Which?" })),
  ).toMatchObject([{ urgent: true, question: "Which?" }]);
});

test("never fails over an agent that was named wrongly", () => {
  expect(read(said({ ...wish, agents: ["own-a", 3] }))).toMatchObject([
    { agents: ["own-a"] },
  ]);
  for (const agents of ["own-a", null, []])
    expect(read(said({ ...wish, agents }))?.[0]).not.toHaveProperty("agents");
});

test.each([
  "no JSON",
  "{}",
  said(),
  said({ ...wish, kind: "other" }),
  said({ ...wish, understood: " " }),
  said({ ...wish, risks: ["fire"] }),
  said({ ...wish, sure: "yes" }),
  said({ ...wish, urgent: "yes" }),
  said(...Array(11).fill(wish)),
])("says what is wrong with %s", (answer) => {
  expect(check(answer)).toHaveProperty("wrong");
  expect(read(answer)).toBeUndefined();
});
