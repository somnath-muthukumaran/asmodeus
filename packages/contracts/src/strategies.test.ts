import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  fitStrategy,
  type Strategy,
  strategyDefaults,
  strategyProblem,
} from "./index.ts";

type Case = {
  name: string;
  base: string;
  change: Record<string, unknown>;
  part?: string;
  text?: string;
  /** Follows from other lines, so no page can set it. */
  shape?: boolean;
};
const cases: Case[] = JSON.parse(
  readFileSync(new URL("../testdata/strategies.json", import.meta.url), "utf8"),
);
const builtIn = (key: string) => strategyDefaults.strategies[key] as Strategy;

function changed({ base, change }: Case) {
  const strategy = structuredClone(builtIn(base));
  for (const [path, value] of Object.entries(change)) {
    const [group, key] = path.split(".") as [string, string?];
    const fields = strategy as unknown as Record<string, object>;
    const into = (key ? fields[group] : fields) as Record<string, unknown>;
    into[key ?? group] = value;
  }
  return strategy;
}

describe("what of a strategy fits together", () => {
  it.each(cases.filter((c) => !c.shape))("$name", (c) => {
    expect(strategyProblem(changed(c))).toEqual(
      c.part && { part: c.part, text: c.text },
    );
  });

  it.each(cases.filter((c) => !c.part))("leaves alone: $name", (c) => {
    const strategy = changed(c);
    expect(fitStrategy(strategy, builtIn("mvp"))).toEqual(strategy);
  });

  it("turns one into the other when the code lands elsewhere", () => {
    const { production, prototype } = strategyDefaults.strategies as Record<
      string,
      Strategy
    >;
    const out = fitStrategy(
      { ...(production as Strategy), lands: "proto" },
      builtIn("mvp"),
    );
    expect(out.stages).toEqual(prototype?.stages);
    expect(out.gates).toEqual(prototype?.gates);
    expect([out.note, out.tries, out.reviewers.risky]).toEqual([
      true,
      "result",
      1,
    ]);
    const back = fitStrategy(
      { ...(prototype as Strategy), lands: "main" },
      builtIn("mvp"),
    );
    expect(back.stages).toEqual(builtIn("mvp").stages);
    expect(back.reviewers.risky).toBe(3);
    expect(strategyProblem(back)?.part).toBe("review");
  });
});
