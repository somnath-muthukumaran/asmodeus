import {
  fitStrategy,
  type Strategy,
  type StrategyRow,
  strategyDefaults,
} from "@asmodeus/contracts";
import { describe, expect, it } from "vitest";
import {
  about,
  compareRows,
  difference,
  duration,
  estimate,
  notDone,
  price,
  stageLines,
  yeses,
} from "./words.ts";

const keys = ["production", "mvp", "prototype", "spike"];
const of = (key: string) => strategyDefaults.strategies[key] as Strategy;
const row = (key: string, part: Partial<StrategyRow> = {}): StrategyRow => ({
  key,
  base: key,
  edited: false,
  strategy: of(key),
  ...part,
});
const mvp = of("mvp");
const changed = (part: Partial<Strategy>, from = mvp) =>
  fitStrategy({ ...from, ...part }, mvp);

describe("the numbers of a strategy", () => {
  it("counts the yeses of one person and of a team", () => {
    expect(keys.map((key) => yeses(of(key), true))).toEqual([9, 6, 2, 2]);
    expect(keys.map((key) => yeses(of(key), false))).toEqual([15, 9, 2, 2]);
  });

  it("knows the example of the built-in ones, and works out the others", () => {
    const said = (key: string) => {
      const { usd, minutes } = estimate(of(key), key);
      return [price(usd), duration(minutes)];
    };
    expect(keys.map(said)).toEqual([
      ["about $28", "about 2.6 h"],
      ["about $21", "about 2.3 h"],
      ["about $2", "about 34 min"],
      ["about $1", "about 19 min"],
    ]);
    const more = changed({ reviewers: { normal: 3, risky: 3, small: 1 } });
    const less = changed({ stages: { ...mvp.stages, ux: "off" } });
    expect(estimate(more, "mvp").usd).toBeGreaterThan(21);
    expect(estimate(less, "mvp").usd).toBeLessThan(21);
  });
});

describe("the comparison", () => {
  const cells = (name: string, alone = true) => {
    const line = compareRows(alone).find((r) => r.name === name);
    return keys.map((key) => line?.text(row(key)));
  };

  it("compares what is checked, the yeses, the cost and the time", () => {
    expect(cells("Look")).toEqual([
      "Waits for a yes",
      "Waits for a yes",
      "No gate",
      "No gate",
    ]);
    expect(cells("You try")).toEqual([
      "Every ticket",
      "The risky ones and the last",
      "The result, once",
      "The result, once",
    ]);
    expect(cells("Reviewers, normal ticket")).toEqual([
      "1",
      "1",
      "None",
      "None",
    ]);
    expect(cells("Reviewers, risky ticket")).toEqual([
      "3",
      "3",
      "None",
      "None",
    ]);
    expect(cells("Limit for a ticket")).toEqual(["$30", "$20", "$8", "$5"]);
    expect(cells("Agents at once")).toEqual(["6", "4", "2", "1"]);
    expect(cells("Can reach main")).toEqual([
      "Yes",
      "Yes",
      "After you promote it",
      "Never",
    ]);
    expect(cells("Documents")[0]).toBe("All, in full");
    expect(cells("Documents")[2]).toBe("One note");
    expect(compareRows(true).map((r) => r.name)).toEqual(
      expect.arrayContaining(["Your yeses", "Price", "Agent time"]),
    );
  });

  it("speaks of people in a team", () => {
    const names = compareRows(false).map((r) => r.name);
    expect(names).toContain("A person tries");
    expect(names.join()).not.toMatch(/\byour?\b/i);
  });
});

describe("what a strategy does not do", () => {
  it("is read from its lines", () => {
    expect(notDone(mvp)).toContain("Only the critical checks have tests.");
    expect(notDone(of("prototype"))).toMatch(
      /Nobody reviews the code\..*Only the main path is tested\..*until it is promoted/,
    );
    expect(notDone(of("spike"))).toContain("Nothing is tested.");
    const quiet = changed({
      stages: { ...mvp.stages, ux: "off" },
      gates: { ...mvp.gates, plan_price: "auto" },
      walk: "never",
    });
    expect(notDone(quiet)).toMatch(
      /Nobody looks at the screens.*No person reads “Plan and price”.*The Tester does not open/,
    );
    expect(notDone(of("production"))).not.toContain("tests");
  });
});

describe("the stages", () => {
  it("shows what runs, what waits and what differs", () => {
    const lines = stageLines(mvp, of("production"));
    expect(lines.map((l) => l.name)).toEqual([
      "Discovery",
      "Requirements",
      "Screen map and screens",
      "Split into tickets",
      "Ticket plan",
      "Tests",
      "Build",
      "Review",
      "In test",
      "Merge",
    ]);
    const at = (key: string) => lines.find((l) => l.key === key);
    expect(at("prd")).toMatchObject({
      depth: "light",
      note: "Light: one page; only what is new",
      differs: true,
      gate: { name: "What", text: "A person", waits: true },
    });
    expect(at("plan")?.differs).toBe(false);
    expect(at("testing")?.gate?.text).toBe("The risky ones and the last");
    expect(stageLines(mvp).some((l) => l.differs)).toBe(false);
  });

  it("says what stands in for documents that are left out", () => {
    const lines = stageLines(of("prototype"));
    expect(lines[1]).toMatchObject({
      depth: "off",
      note: "One note takes its place",
    });
    expect(lines[1]?.gate).toBeUndefined();
    expect(lines.find((l) => l.key === "tests")?.agents).toEqual(["builder"]);
  });
});

describe("moving from one to another", () => {
  it("lists what stops and what starts", () => {
    const down = difference(of("production"), of("prototype"));
    expect(down.starts).toEqual([]);
    expect(down.stops).toEqual(
      expect.arrayContaining([
        "Requirements no longer runs",
        "What no longer waits for a person",
        "Review drops to no review",
        "Risky tickets no longer get three Reviewers",
        "Testing drops to the main path",
        "Work no longer lands on main",
      ]),
    );
    const up = difference(of("prototype"), of("production"));
    expect(up.stops).toEqual([]);
    expect(up.starts).toHaveLength(down.stops.length);
    expect(difference(mvp, mvp)).toEqual({ stops: [], starts: [] });
  });
});

describe("what a strategy is", () => {
  it("names what differs in an own and in a changed one", () => {
    const own = changed({ stages: { ...mvp.stages, ux: "off" }, custom: true });
    expect(about(row("own-1", { base: "mvp", strategy: own }))).toBe(
      "Made from MVP. What differs: Screen map and screens no longer runs; Look no longer waits for a person.",
    );
    expect(
      about(row("own-1", { base: "mvp", strategy: { ...mvp, custom: true } })),
    ).toBe("Made from MVP. It checks the same.");
    const edited = row("mvp", {
      edited: true,
      strategy: changed({ tests: "all" }),
    });
    expect(about(edited)).toBe(
      `${mvp.about} Changed here: Testing becomes a test for every check.`,
    );
    expect(about(row("mvp"))).toBe(mvp.about);
  });
});
