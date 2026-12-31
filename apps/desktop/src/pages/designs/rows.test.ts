import type { DesignedItem, Me, Screen } from "@asmodeus/contracts";
import { describe, expect, it } from "vitest";
import { person } from "../../app/testserver.ts";
import { card, idea, people } from "../tickets/testing.ts";
import { filesOf, flowsOf, itemsOf } from "./rows.ts";

const designed = (part: Partial<DesignedItem> = {}): DesignedItem => ({
  itemKind: "idea",
  itemId: "i7",
  number: "IDEA-7",
  title: "Refunds",
  appId: "a1",
  ownerId: "p2",
  drawing: false,
  screens: [],
  ...part,
});
const row = (state: DesignedItem["screens"][number]["state"], n = 1) => ({
  rowId: `S${n}`,
  name: `Screen ${n}`,
  state,
});
const drawn = (folder: string, flow: string): Screen => ({
  id: folder,
  revision: 1,
  createdAt: "",
  updatedAt: "",
  appId: "a1",
  repositoryId: "r1",
  folder,
  flow,
  name: folder.split("/").at(-1) ?? "",
  version: 1,
  state: "drawing",
  files: { main: { file: `${folder}/default.html`, fingerprint: "f" } },
});
const designer = person(["design"]);
const developer = person(["developer"]);
const lead = person(["lead"]);
const look = (waits: string[]) => {
  const one = card("c1", "i7", waits);
  return {
    ...one,
    decision: { ...one.decision, kind: "look" as const, itemId: "i7" },
  };
};
const of = (item: DesignedItem, me: Me, waits?: string[]) => {
  const [one] = itemsOf(
    { items: [item], screens: [] },
    { cards: waits ? [look(waits)] : [], people, ideas: [idea(7)], me },
  );
  return [one?.column, one?.line.text, one?.needs];
};

describe("where a design stands", () => {
  it.each([
    ["designer", designer, "Needs you: first screen", true],
    ["who may draw", lead, "No screens yet", false],
    ["who only looks", developer, "A designer has not started yet", false],
  ])("needs screens, for %s", (_, me, words, needs) => {
    expect(of(designed(), me)).toEqual(["none", words, needs]);
    expect(of(designed({ screens: [row("no_file")] }), me)[0]).toBe("none");
  });

  it("is being designed", () => {
    expect(of(designed({ drawing: true }), lead)).toEqual([
      "design",
      "The Designer is drawing",
      false,
    ]);
    const changes = designed({ screens: [row("changes_asked")] });
    expect(of(changes, designer)).toEqual([
      "design",
      "Needs you: changes asked",
      true,
    ]);
    expect(of(changes, lead)[1]).toBe("Changes asked");
    const draft = designed({ screens: [row("drawing"), row("no_file", 2)] });
    expect(of(draft, lead)[1]).toBe("Draft, nobody was asked yet");
  });

  it("waits for a yes, also for a ticket of the idea", () => {
    const item = designed({ screens: [row("in_review"), row("signed", 2)] });
    expect(of(item, designer, ["p1"])).toEqual([
      "wait",
      "Needs you: one yes",
      true,
    ]);
    expect(of(item, lead, ["p2"])[1]).toBe("Waits for Kim Sand");
    const ticket = { ...item, itemKind: "ticket" as const, itemId: "t1" };
    expect(of({ ...ticket, ideaId: "i7" }, designer, ["p1"])[2]).toBe(true);
  });

  it("is signed when every screen is", () => {
    expect(of(designed({ screens: [row("signed")] }), lead)).toEqual([
      "signed",
      "Ready to build from",
      false,
    ]);
  });
});

it("puts the files into their flows", () => {
  const flows = flowsOf([
    drawn("refunds/form", "Refunds"),
    drawn("start", "Other screens"),
    drawn("refunds/check", "Refunds"),
  ]);
  expect(flows.map((f) => [f.path, f.screens.map((s) => s.name)])).toEqual([
    ["docs/design/", ["start"]],
    ["docs/design/refunds/", ["check", "form"]],
  ]);
  expect(filesOf(drawn("a/b", "A"))).toEqual([
    { state: "main", name: "default.html" },
  ]);
});
