import type { MapRow, Point, Ticket } from "@asmodeus/contracts";
import { describe, expect, it } from "vitest";
import { ticket } from "../../tickets/testing.ts";
import { document } from "../../tickets/ticket/testing.ts";
import { coverageOf, groupsOf, pointsOf } from "./rows.ts";

const screens: MapRow[] = [
  { id: "S1", name: "Payouts list", change: "new", why: "" },
  { id: "S2", name: "Delay alert", change: "new", why: "" },
];
const points: Point[] = [
  { number: 1, text: "See every payout" },
  { number: 2, text: "Hear of a delay" },
];
const at = { repositoryId: "r1", branch: "b", merged: false };
const all: Ticket[] = [
  ticket(1, {
    title: "Ledger",
    state: "ready_for_plan",
    covers: { points: [1], screenIds: [] },
    repositories: [at],
    size: "strong",
    risks: ["money"],
    range: { low: 6, high: 8 },
  }),
  ticket(2, {
    title: "List",
    state: "ready_for_plan",
    needsIds: ["t1"],
    covers: { points: [], screenIds: ["S1"] },
    size: "small",
  }),
  ticket(3, {
    title: "Alerts",
    state: "waiting_for_screens",
    needsIds: ["t1"],
    covers: { points: [2], screenIds: ["S2"] },
  }),
];
const groups = (tickets: Ticket[]) =>
  groupsOf(tickets, screens, [{ id: "r1", name: "payments-api" }]);

describe("the split", () => {
  it("groups the tickets by what they wait for, and names it", () => {
    const found = groups(all);
    expect(found.map((one) => one.title)).toEqual([
      "Can start now · 1",
      "Waiting for other tickets · 1",
      "Waiting for screens · 1",
    ]);
    const rows = found.flatMap((one) => one.rows);
    expect(rows.map((row) => row.note)).toEqual([
      "payments-api · covers 1 point",
      "covers 1 screen · waits for Ledger",
      "covers 1 point and 1 screen · waits for the screen Delay alert · waits for Ledger",
    ]);
    expect(rows.map((row) => row.cells)).toEqual([
      ["Large", "$6 to $8"],
      ["Small", "Not known"],
      ["", "Not known"],
    ]);
    expect(rows[0]?.flags?.[0]?.word).toBe("Risky: money");
  });

  it("shows no price to who may not see one", () => {
    const { range: _, ...first } = all[0] as Ticket;
    expect(groups([first])[0]?.rows[0]?.cells).toEqual(["Large"]);
  });

  it("starts what waited once the other ticket is in main", () => {
    const [first, ...rest] = all as [Ticket, ...Ticket[]];
    const now = groups([{ ...first, state: "ready_to_release" }, ...rest]);
    expect(now[0]?.rows.map((row) => row.title)).toContain("List");
  });

  it("finds each point and screen that no ticket does", () => {
    expect(coverageOf(points, screens, all).open).toEqual([]);
    const { open, rows } = coverageOf(points, screens, all.slice(0, 2));
    expect(open.map((one) => one.name)).toEqual([
      "2. Hear of a delay",
      "Screen: Delay alert",
    ]);
    expect(rows[0]?.by).toEqual(["t1"]);
  });

  it("takes the points of the requirements, or of a note", () => {
    const note = document("n", { type: "note", points });
    expect(pointsOf([note])).toBe(points);
    const text = document("r", {
      type: "requirements",
      points: points.slice(1),
    });
    expect(pointsOf([note, text])).toHaveLength(1);
    expect(pointsOf([])).toEqual([]);
  });
});
