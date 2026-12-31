// What the rest of the runner sees. Nothing of the library underneath shows here.
// The first four are shaped as in the agreement between the apps (openapi.yaml).
import type { PlanWindow } from "@asmodeus/contracts";

export type ToolKey = "claude" | "codex" | "opencode";
export type ModelSize = "small" | "standard" | "strong";
export type HowKnown = "reported" | "worked_out" | "estimated" | "not_known";

export interface Usage {
  provider: string;
  /** The model that was asked for. The tools do not say when another one answered. */
  model: string;
  size: ModelSize;
  /** Tokens of the input without the cache. */
  input: number;
  cacheWrite?: number;
  cacheRead?: number;
  output: number;
  usd?: number;
  howKnown: HowKnown;
  coveredByPlan: boolean;
  /** How much of the plan is used, when the tool says so. */
  windows?: PlanWindow[];
}

export interface Model {
  key: string;
  name: string;
  about: string;
}

export type ToolState =
  | { state: "works"; version: string; models: Model[] }
  | { state: "not_installed"; steps: string[] }
  | { state: "needs_sign_in"; version: string; command: string }
  | {
      state: "failed";
      version?: string;
      reason: string;
      /** What an administrator can run, and what it is for. */
      command?: string;
      why?: string;
    };

export interface Abilities {
  asksBeforeActing: boolean;
  reportsDollars: boolean;
  reportsCacheWrite: boolean;
  showsAnsweringModel: boolean;
  /** "other": the plan counts in other periods than five hours and a week. */
  planWindows: "five_hours_and_week" | "other";
  ownServerPerRun: boolean;
}

export interface RunPlace {
  id: string;
  folder: string;
  home: string;
  /** A folder of the library that the tool has to read, but not write. */
  plugin?: string;
}

export interface Launched {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** Programs of the space between the start program and the tool. */
  levels?: number;
}

/**
 * Says how a tool is started for a run, for example inside a closed space.
 * A tool is never started for a run in any other way.
 */
export type Launch = (
  tool: ToolKey,
  run: RunPlace,
  args: string[],
  env: Record<string, string>,
) => Launched | Promise<Launched>;

export type Outcome = "done" | "stopped" | "failed";
type Progress = "running" | "done" | "failed" | "stopped";

export type StepBody =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | {
      type: "command";
      id: string;
      command: string;
      status: Progress;
      output?: string;
      exitCode?: number;
    }
  | { type: "file"; id: string; path: string; status: Progress }
  | { type: "question"; text: string }
  | { type: "error"; message: string }
  | { type: "end"; outcome: Outcome };

/** `cursor` counts up by one from 1 within a run. */
export type Step = StepBody & { cursor: number };

export type Effort = "low" | "medium" | "high";

export interface StartOptions {
  tool: ToolKey;
  model: string;
  size: ModelSize;
  /** The folder the tool works in. */
  folder: string;
  /** A new, empty home for this run. */
  home: string;
  text: string;
  effort?: Effort;
  coveredByPlan?: boolean;
  /**
   * Answers a tool that asks before it acts. Without it the tool is told not to
   * ask, and the closed space holds it.
   */
  permit?: Permit;
  /** The agent only reads what it is given, and is offered no tool. */
  noTools?: boolean;
  /** Folders outside its own that the closed space lets it read. */
  reads?: string[];
}

/** `name` is the tool that wants to act, `input` what it wants to do. */
export type Permit = (asked: {
  name: string;
  input: Record<string, unknown>;
}) => Promise<{ allow: true } | { allow: false; message: string }>;

/** How full the chat of an agent is, in tokens. */
export interface Context {
  used: number;
  /** What the model can take, when the tool says. */
  window?: number;
}

export interface Ended {
  outcome: Outcome;
  reason?: string;
}

export interface Run {
  id: string;
  /** Ends the step that is running. The chat is kept. */
  stop(): Promise<void>;
  send(text: string): Promise<void>;
  /**
   * Another model of the same tool goes on in this chat, between two turns.
   * Gives back what the one before used.
   */
  change?(model: string): Promise<Usage | undefined>;
  steps(after?: number): Promise<Step[]>;
  onStep(listener: (step: Step) => void): () => void;
  /**
   * What the agent has said in this turn, with the text that it is in the middle
   * of. Keys in it are not covered yet.
   */
  saying?(): string;
  /** Undefined while the tool has not named any numbers. */
  usage(): Usage | undefined;
  /** Undefined while the tool has not said. */
  context?(): Context | undefined;
  /** The end of the turn that runs now, or of the last one. */
  readonly finished: Promise<Ended>;
  /** Drops the connection to the tool's service and opens a new one. */
  reconnect(): Promise<void>;
  /** Ends the run and every program it started. */
  close(): Promise<void>;
}
