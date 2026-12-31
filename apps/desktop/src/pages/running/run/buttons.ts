// Which buttons a run has. Each one shown is one that works now.
import type { RunRow } from "@asmodeus/contracts";

/** The highest thing that carries the pause. */
export type PausedAt = "all" | "idea" | "ticket" | "own";

export type Facts = {
  state: RunRow["state"];
  /** Of the task, when the run has one. Undefined while it is not known. */
  task: "none" | "open" | "done" | "stopped" | undefined;
  /** Undefined while it is not known. */
  pausedAt: PausedAt | undefined;
  /** The person who reads has it in their own hands. */
  withMe: boolean;
};

export type Rights = {
  steer: boolean;
  takeOver: boolean;
  /** Move it to another model. The server looks at the state too. */
  handOff: boolean;
  /** Stop a task. */
  cancel: boolean;
  /** Continue all. */
  pauseAll: boolean;
  /** Steer the idea above. */
  steerIdea: boolean;
};

export type Buttons = {
  main?:
    | "pause"
    | "continue"
    | "continue_ticket"
    | "continue_idea"
    | "continue_all"
    | "start_again";
  stop?: true;
  handOff?: true;
  takeOver?: true;
  handBack?: true;
};

type State = RunRow["state"];

const pausable: State[] = ["waiting_to_start", "working", "interrupted"];
const stoppable: State[] = [...pausable, "stuck", "waiting", "paused"];
const takeable: State[] = [
  "working",
  "stuck",
  "waiting",
  "paused",
  "interrupted",
];

function mainOf(
  { state, task, pausedAt }: Facts,
  may: Rights,
): Buttons["main"] {
  if (state === "stopped") {
    return task === "stopped" && may.steer ? "start_again" : undefined;
  }
  if (state === "paused") {
    if (pausedAt === "all") return may.pauseAll ? "continue_all" : undefined;
    if (pausedAt === "idea") {
      return may.steerIdea ? "continue_idea" : undefined;
    }
    if (!pausedAt || !may.steer) return undefined;
    return pausedAt === "ticket" ? "continue_ticket" : "continue";
  }
  return pausable.includes(state) && may.steer ? "pause" : undefined;
}

export function buttonsFor(facts: Facts, may: Rights): Buttons {
  const { state, task, withMe } = facts;
  const main = mainOf(facts, may);
  return {
    ...(main && { main }),
    // Without a task it would cancel the whole ticket or idea.
    ...(task === "open" &&
      may.cancel &&
      stoppable.includes(state) && { stop: true }),
    ...(may.handOff && { handOff: true }),
    ...(may.takeOver && takeable.includes(state) && { takeOver: true }),
    ...(withMe && state === "with_person" && { handBack: true }),
  };
}
