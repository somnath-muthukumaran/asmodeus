// The words and tones of the checks of a ticket.
import type {
  CheckProof,
  CheckState,
  CheckWithProof,
  Role,
} from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";
import { roleNames } from "../../../../app/words.ts";

export type Shown = CheckState | "running";

export const stateWords: Record<Shown, { tone: Tone; word: string }> = {
  not_written: { tone: "neutral", word: "Not written yet" },
  written: { tone: "neutral", word: "Written" },
  failing: { tone: "bad", word: "Failing" },
  passed: { tone: "good", word: "Passed" },
  passed_by_hand: { tone: "good", word: "Passed by hand" },
  running: { tone: "info", word: "Running again" },
};

/** While the tests run again, those of a check do not count. */
export function shownState(
  { check, tests }: CheckWithProof,
  running: boolean,
): Shown {
  return running && tests.length && check.state !== "passed_by_hand"
    ? "running"
    : check.state;
}

export const filters = [
  {
    value: "all",
    label: "All",
    has: (_: Shown) => true,
    empty: ["No checks yet", "The checks are written when work begins."],
  },
  {
    value: "failing",
    label: "Failing",
    has: (state: Shown) => state === "failing",
    empty: ["Nothing is failing", "Every test that could run has passed."],
  },
  {
    value: "notrun",
    label: "Not run",
    has: (state: Shown) => state === "not_written" || state === "written",
    empty: ["Everything has run", "Every check has been run or tried."],
  },
] as const;

export const outcomeWords: Record<CheckProof["outcome"], string> = {
  passed: "Passed",
  failed: "Failed",
  not_run: "Not run",
};

export function evidenceWords(one: CheckProof | undefined, technical: boolean) {
  if (!one) return technical ? "Log and screenshots after the run" : "None yet";
  if (one.from === "person") return "Tried by a person";
  if (one.from === "agent") return "An agent looked";
  return technical ? "Test log" : "The tests ran";
}

/** Who may check by hand, in the words of a sentence. */
export function whoByHand(roles: Role[], alone: boolean) {
  const names = alone ? [] : roles.map((role) => roleNames[role]);
  const all = ["the owner of the ticket", ...names];
  const last = all.pop();
  const who = all.length ? `${all.join(", ")} and ${last}` : last;
  return `Only ${who} can check it by hand.`;
}

export const summaryLine = (states: Shown[]) => {
  const passed = states.filter(
    (s) => s === "passed" || s === "passed_by_hand",
  ).length;
  const failing = states.filter((s) => s === "failing").length;
  const line = `${passed} of ${states.length} checks passed`;
  return failing ? `${line}, ${failing} failing` : line;
};
