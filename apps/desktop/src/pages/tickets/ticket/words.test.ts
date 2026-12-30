import { expect, it } from "vitest";
import { people, ticket } from "../testing.ts";
import { event } from "./testing.ts";
import { agentName, eventText, runName, spendLine } from "./words.ts";

const names = { me: "p1", alone: false, people };
const said = (...args: Parameters<typeof event>) =>
  eventText(event(...args).event as never, names);

it("tells events in short sentences, never with raw state names", () => {
  expect(said("pause")).toBe("Kim Sand paused the work.");
  expect(said("next_step", { before: "dev_plan", after: "in_dev" })).toBe(
    "The ticket moved to “In dev”.",
  );
  expect(said("next_step", { after: "something_new" })).toBe(
    "The ticket changed.",
  );
  const task = { ...event("hand_in", { after: "done" }).event, part: "BE" };
  expect(eventText(task as never, names)).toBe("Backend: a task is done.");
});

it("names the agent of a stage", () => {
  expect(
    (["prd", "screens", "plan", "build", "tests", "review"] as const).map(
      agentName,
    ),
  ).toEqual(["Shaper", "Designer", "Planner", "Builder", "Tester", "Reviewer"]);
});

it("shows task numbers only with technical details", () => {
  const row = { part: "BE", taskNumber: "GA-1-BE.T3" } as never;
  expect(runName(row, false)).toBe("Backend 3");
  expect(runName(row, true)).toBe("GA-1-BE.T3");
});

it("never shows an unknown price as nothing", () => {
  expect(spendLine(ticket(1, { spend: 9.4, limit: 20 }))).toBe(
    "$9.40 of $20 spent",
  );
  expect(spendLine(ticket(1, { limit: 20, priceNotKnown: true }))).toBe(
    "price not known · limit $20",
  );
  expect(spendLine(ticket(1))).toBeUndefined();
});
