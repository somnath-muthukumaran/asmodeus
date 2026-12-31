// What of a strategy fits together. The server has the same rules in Go, and
// both are tested with the same table.
import type { Strategy, StrategyPart } from "./index.ts";

export type StrategyProblem = { part: StrategyPart; text: string };

/** Why it cannot be saved, for what a person can set. */
export function strategyProblem(s: Strategy): StrategyProblem | undefined {
  const main = s.lands === "main";
  const name = s.name.trim();
  if (!name || [...name].length > 60)
    return {
      part: "name",
      text: "The strategy needs a name of 60 signs at most.",
    };
  if (!(s.ticketBudgetUSD >= 1 && s.ticketBudgetUSD <= 1000))
    return {
      part: "limits",
      text: "The limit for a ticket is between $1 and $1,000.",
    };
  if (s.copiesAtOnce < 1 || s.copiesAtOnce > 20)
    return { part: "limits", text: "Between 1 and 20 agents work at once." };
  if (main && s.reviewers.normal < 1)
    return {
      part: "review",
      text: "Work that goes into main needs at least one Reviewer.",
    };
  if (main && s.tests === "none")
    return {
      part: "tests",
      text: "Work that goes into main needs tests, at least for the main path.",
    };
  if (main && (s.stages.prd === "off" || s.stages.slicing === "off"))
    return {
      part: "stages",
      text: "Work that goes into main needs the requirements and the split into tickets.",
    };
  if (s.documentReader === "never" && Object.values(s.gates).includes("auto"))
    return {
      part: "reader",
      text: "What goes on by itself needs a second reader.",
    };
  return undefined;
}

/**
 * Sets the lines that follow from the others. `usual` gives what is missing when
 * work goes into main again, after it had only one note.
 */
export function fitStrategy(s: Strategy, usual: Strategy): Strategy {
  const { normal } = s.reviewers;
  const small = Math.min(normal, 1);
  if (s.lands !== "main") {
    return {
      ...s,
      note: true,
      stages: {
        discovery: "off",
        prd: "off",
        ux: "off",
        slicing: "off",
        plan: "off",
        build: "light",
        release: "off",
      },
      gates: { what: "none", look: "none", plan_price: "none" },
      tries: "result",
      documentReader: "never",
      walk: "never",
      reviewers: { normal, risky: normal, small },
    };
  }
  const from = s.note
    ? {
        ...s,
        stages: usual.stages,
        gates: usual.gates,
        documentReader: usual.documentReader,
        walk: usual.walk,
        tries: usual.tries,
      }
    : s;
  const { stages, gates } = from;
  const gate = (off: boolean, mode: Strategy["gates"]["what"]) =>
    off ? "none" : mode === "none" ? "person" : mode;
  return {
    ...from,
    note: false,
    stages: { ...stages, build: "full", release: "full" },
    gates: {
      what: gate(stages.prd === "off", gates.what),
      look: gate(stages.ux === "off", gates.look),
      plan_price: gate(stages.slicing === "off", gates.plan_price),
    },
    reviewers: { normal, risky: 3, small },
  };
}
