// The words of the page of one ticket.
import {
  agentDefaults,
  type Event,
  type IdeaState,
  type ItemEntry,
  type PersonShort,
  type RunRow,
  type StageKey,
  states,
  type Ticket,
  type TicketState,
} from "@asmodeus/contracts";
import { stateName as ideaState } from "../../ideas/words.ts";
import { limit, partName, spent, stateName } from "../words.ts";

export type Names = { me: string; alone: boolean; people: PersonShort[] };

export function nameOf({ me, people }: Names, id: string | undefined) {
  if (id === me) return "You";
  return people.find((p) => p.id === id)?.name ?? "Someone";
}

/** Stages that no agent names as its own. */
const ownAgents: Partial<Record<StageKey, string>> = {
  map: "designer",
  screens: "designer",
  tests: "tester",
};

export function agentName(stage: StageKey) {
  const found = agentDefaults.agents.find((agent) =>
    ownAgents[stage]
      ? agent.key === ownAgents[stage]
      : (agent.stages as string[]).includes(stage),
  );
  return found?.name ?? "Agent";
}

/** "Backend 3", or the full number with technical details on. */
export function runName(run: RunRow, technical: boolean) {
  if (run.taskNumber) return taskName(run.taskNumber, run.part, technical);
  const agent = agentName(run.stage);
  return run.part ? `${agent} · ${partName(run.part, technical)}` : agent;
}

export function taskName(
  number: string,
  part: string | undefined,
  technical: boolean,
) {
  if (technical) return number;
  const n = /\d+$/.exec(number)?.[0] ?? "";
  return `${partName(part ?? "", technical)} ${n}`.trim();
}

export const runState = (state: RunRow["state"]) =>
  states.run.states[state]?.name ?? "Unknown";

export function withWhom(names: Names, id: string) {
  if (id === names.me) return "With you";
  return `With ${nameOf(names, id)}`;
}

const ideaEvents: Partial<Record<Event["command"], [string, string]>> = {
  create: ["wrote this idea", "This idea was written"],
  decline: ["declined the idea", "The idea was declined"],
  reopen: ["opened the idea again", "The idea was opened again"],
  cancel: ["cancelled the idea", "The idea was cancelled"],
};

/** What happened to an idea, with and without a person. Nothing for a new stage. */
function ideaEvent({ command, before, after }: Event) {
  if (command !== "archive") return ideaEvents[command];
  if (after === "archived") {
    return ["archived the idea", "The idea was archived"];
  }
  return before === "archived"
    ? ["brought the idea back", "The idea was brought back"]
    : undefined;
}

const taskEvents: Record<string, string> = {
  done: "a task is done",
  stuck: "a task is stuck",
  waiting: "a task is waiting",
  stopped: "a task was stopped",
};

/** One short sentence for what happened. */
export function eventText(
  { event, part }: NonNullable<ItemEntry["event"]>,
  names: Names,
) {
  const who =
    event.actor.kind === "person" ? nameOf(names, event.actor.id) : undefined;
  const by = (did: string, without: string) =>
    who ? `${who} ${did}.` : `${without}.`;
  if (part) {
    const what = taskEvents[event.after ?? ""] ?? "a task changed";
    return `${partName(part)}: ${what}.`;
  }
  const [did, without] = (event.object === "idea" && ideaEvent(event)) || [];
  if (did && without) return by(did, without);
  switch (event.command) {
    case "create":
      return by("wrote this ticket", "This ticket was written");
    case "pause":
      return by("paused the work", "The work was paused");
    case "continue":
      return by("continued the work", "The work goes on");
    case "cancel":
      return by("cancelled the ticket", "The ticket was cancelled");
  }
  const after = event.after ?? "";
  if (event.object === "idea") {
    return Object.hasOwn(states.idea.states, after)
      ? `The idea moved to “${ideaState(after as IdeaState)}”.`
      : "The idea changed.";
  }
  return Object.hasOwn(states.ticket.states, after)
    ? `The ticket moved to “${stateName(after as TicketState)}”.`
    : "The ticket changed.";
}

/** What was spent against the limit. An unknown amount is never shown as 0. */
export function spendLine({
  spend,
  limit: max,
  priceNotKnown,
}: Pick<Ticket, "spend" | "limit" | "priceNotKnown">) {
  const some = priceNotKnown ? "some work has no known price" : undefined;
  if (spend === undefined) {
    const words = [
      priceNotKnown && "price not known",
      max !== undefined && `limit ${limit(max)}`,
    ];
    return words.filter(Boolean).join(" · ") || undefined;
  }
  const words =
    max === undefined
      ? `${spent(spend)} spent`
      : `${spent(spend)} of ${limit(max)} spent`;
  return some ? `${words} · ${some}` : words;
}

export const checksLine = (checks: { passed: number; total: number }) =>
  `${checks.passed} of ${checks.total} checks passed`;
