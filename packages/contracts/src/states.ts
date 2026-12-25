import json from "../states.json" with { type: "json" };
import type { components } from "./types.gen.ts";

type Schemas = components["schemas"];

export type StateObject = Schemas["StateObject"];
export type State = Schemas[
  | "IdeaState"
  | "DocumentState"
  | "ScreenState"
  | "TicketState"
  | "TaskState"
  | "RunState"
  | "CheckState"
  | "ReleaseState"
  | "DecisionState"
  | "PageState"
  | "SkillState"
  | "AgentState"
  | "StageRunState"];

/** One change of state to be judged. */
export interface Step {
  object: StateObject;
  /** Left out for a new object. */
  from?: State;
  to: State;
  /** The state the object had before `from`. */
  previous?: State;
  /** The states the strategy switched off. */
  skipped?: State[];
}

export interface StateInfo {
  name: string;
  next: string[];
  optional?: boolean;
  returns?: boolean;
  /** Shown instead of `name` when the work does not land in main. */
  nameOnOwnBranch?: string;
}

export interface Machine {
  start: string[];
  states: Record<string, StateInfo>;
}

export const states: Record<StateObject, Machine> = json;

/** Returns nothing if the step is allowed, and otherwise the reason. */
export function checkStep(step: Step): string | undefined {
  const { object, from, to, previous, skipped = [] } = step;
  if (!Object.hasOwn(states, object)) return `Unknown object “${object}”.`;
  const machine = states[object];
  const thing = object.replaceAll("_", " ");
  const article = /^[aeiou]/.test(thing) ? "An" : "A";

  const info = (key: string) =>
    Object.hasOwn(machine.states, key) ? machine.states[key] : undefined;
  const name = (key: string) => info(key)?.name ?? key;
  const names = (keys: string[]) => keys.map(name).join(", ");
  const off = (key: string) => (skipped as string[]).includes(key);

  const given = [from, to, previous, ...skipped].filter((key) => !!key);
  const unknown = given.find((key) => !info(key as string));
  if (unknown !== undefined || !to || skipped.some((key) => !key)) {
    return `Unknown state “${unknown ?? ""}” of ${article.toLowerCase()} ${thing}.`;
  }
  const required = skipped.find((key) => !info(key)?.optional);
  if (required) return `“${name(required)}” cannot be switched off.`;

  const switchedOff = `“${name(to)}” is switched off for this ${thing}.`;
  if (!from) {
    if (!machine.start.includes(to)) {
      const allowed = machine.start.filter((key) => !off(key));
      return `${article} ${thing} cannot start as “${name(to)}”. Allowed: ${names(allowed)}.`;
    }
    return off(to) ? switchedOff : undefined;
  }
  if (from === to) return `${article} ${thing} is already “${name(to)}”.`;
  if (off(to)) return switchedOff;

  const allowed = after(machine, from, off);
  if (
    info(from)?.returns &&
    previous &&
    !off(previous) &&
    info(previous)?.next.includes(from) &&
    !allowed.includes(previous)
  ) {
    allowed.push(previous);
  }
  if (allowed.includes(to)) return undefined;
  if (allowed.length === 0) return `Nothing follows “${name(from)}”.`;
  return `${article} ${thing} cannot go from “${name(from)}” to “${name(to)}”. Allowed: ${names(allowed)}.`;
}

/**
 * The states that can follow `from`, passing over those switched off.
 * A state that was passed over does not open a way to cancel or archive.
 */
function after(
  machine: Machine,
  from: string,
  off: (key: string) => boolean,
): string[] {
  const found: string[] = [];
  const seen = new Set([from]);
  const walk = (key: string) => {
    for (const next of machine.states[key]?.next ?? []) {
      if (seen.has(next)) continue;
      if (key !== from && machine.states[next]?.returns) continue;
      seen.add(next);
      if (off(next)) walk(next);
      else found.push(next);
    }
  };
  walk(from);
  return found;
}
