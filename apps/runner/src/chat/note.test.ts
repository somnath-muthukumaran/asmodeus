import type { NoteTicket } from "@asmodeus/contracts";
import { expect, test } from "vitest";
import { word } from "./note.ts";

const tickets: NoteTicket[] = [
  { number: "GA-1", title: "Partial refunds", kind: "new", about: "" },
  { number: "GA-2", title: "Two messages", kind: "fixed", about: "" },
];
const one = { number: "GA-1", kind: "new", text: " Refund a part. " };
const two = { number: "GA-2", kind: "fixed", text: "One message only." };
const said = (...lines: unknown[]) => `Here:\n${JSON.stringify({ lines })}`;

test("each ticket has one line", () => {
  expect(word(said(two, one), tickets)).toEqual({
    lines: [two, { ...one, text: "Refund a part." }],
  });
});

test.each([
  ["no JSON", "Sure.", "not JSON"],
  ["no list", "{}", "has to be a list"],
  [
    "a ticket of another release",
    said(one, two, { ...one, number: "GA-9" }),
    "one of the tickets",
  ],
  ["a ticket twice", said(one, one, two), "GA-1 has two lines"],
  ["a ticket without a line", said(one), "GA-2 has no line"],
  ["another heading", said(one, { ...two, kind: "great" }), "has to be one of"],
  ["no words", said(one, { ...two, text: " " }), "has to be a text"],
  [
    "too many words",
    said(one, { ...two, text: "a".repeat(501) }),
    "longer than",
  ],
  ["nothing", said(null), "one of the tickets"],
])("%s is not taken", (_, answer, wrong) => {
  expect(word(answer, tickets)).toEqual({
    wrong: expect.stringContaining(wrong),
  });
});
