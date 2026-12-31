// What the page about coding tools says, in words.
import {
  type AgentMove,
  agentDefaults,
  type ProviderList,
  type ProviderPerson,
  type ProviderProfile,
  type ProviderRow,
  type ProviderRules,
  providerDefaults,
  type ToolConnectionState,
} from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";
import { modelName, providerName } from "../../running/rows.ts";

export const page = "/settings/providers";

const abouts: Record<string, string> = {
  claude: "The coding agent of Anthropic.",
  codex: "The coding agent of OpenAI.",
  opencode: "An open source coding agent. It works with models of many makers.",
};

export const about = (key: string) => abouts[key] ?? "";

export const makerOf = (key: string) =>
  providerDefaults.providers.find((p) => p.key === key)?.by ?? "";

export const commandOf = (key: string) =>
  providerDefaults.providers.find((p) => p.key === key)?.command ?? key;

export const connections: Record<
  ToolConnectionState,
  { word: string; tone: Tone }
> = {
  connected: { word: "Connected", tone: "good" },
  expired: { word: "Sign-in expired", tone: "warn" },
  not_connected: { word: "Not connected", tone: "neutral" },
  not_installed: { word: "Not installed", tone: "neutral" },
  not_ready: { word: "Did not pass its check", tone: "warn" },
};

export const connectionOf = (
  person: ProviderPerson | undefined,
  key: string,
): ToolConnectionState =>
  person?.tools.find((one) => one.tool === key)?.state ?? "not_connected";

export const agentName = (key: string) =>
  agentDefaults.agents.find((a) => a.key === key)?.name ?? key;

/** The agents of some moves, each once. */
export const agentsOf = (moves: AgentMove[]) => [
  ...new Set(moves.map((move) => agentName(move.agent))),
];

/** "Planner, Builder to Codex · GPT-5", one line for each model. */
export function movesOf(moves: AgentMove[], technical: boolean) {
  const waits = "no model of this size is left, so this work waits for you";
  const lines = new Map<string, AgentMove[]>();
  for (const move of moves) {
    const to = move.goesTo
      ? `${providerName(move.goesTo.provider)} · ${modelName(move.goesTo.model, technical)}`
      : waits;
    lines.set(to, [...(lines.get(to) ?? []), move]);
  }
  return [...lines].map(
    ([to, some]) =>
      `${agentsOf(some).join(", ")}${to === waits ? ":" : " to"} ${to}`,
  );
}

/** The names of models. Two that read the same are told apart by their own. */
export function modelNames(models: string[], technical: boolean) {
  const short = models.map((model) => modelName(model, technical));
  return new Map(
    models.map((model, at) => [
      model,
      short.filter((name) => name === short[at]).length > 1
        ? `${short[at]} (${model})`
        : (short[at] as string),
    ]),
  );
}

export const allowedModels = (row: ProviderRow) =>
  row.models.filter((model) => !model.off);

/** The place in the order, counted without those that are off. */
export function placeIn(list: ProviderList, key: string) {
  const at = list.providers
    .filter((row) => !row.off)
    .findIndex((row) => row.key === key);
  return at < 0 ? undefined : at + 1;
}

/** What happens to work here when the plan is used up. */
export function whenUsedUp(list: ProviderList, key: string) {
  if (list.rules.whenUsedUp === "ask") return "Tasks pause and ask their owner";
  const on = list.providers.filter((row) => !row.off);
  const at = on.findIndex((row) => row.key === key);
  const next = [...on.slice(at + 1), ...on.slice(0, Math.max(at, 0))][0];
  return next
    ? `Tasks hand off to ${providerName(next.key)}`
    : "Tasks wait; no other provider is allowed";
}

export const people = (n: number, of: number) => `${n} of ${of}`;

export const profilesOf = (rules: ProviderRules): ProviderProfile[] =>
  rules.profiles ?? [];

/** Said wherever a profile stands, for as long as it is so. */
export const notYet =
  "Nobody can sign in to a profile yet, so no work goes to it.";

/** The rules with one model or tool on or off. */
export const withModel = (
  rules: ProviderRules,
  provider: string,
  model: string,
  on: boolean,
): ProviderRules => {
  const left = rules.modelsOff.filter(
    (one) => one.provider !== provider || one.model !== model,
  );
  return { ...rules, modelsOff: on ? left : [...left, { provider, model }] };
};

export const withProvider = (
  rules: ProviderRules,
  key: string,
  on: boolean,
): ProviderRules => {
  const left = rules.providersOff.filter((one) => one !== key);
  return { ...rules, providersOff: on ? left : [...left, key] };
};

/** The order with one tool a step up or down. */
export function moved(keys: string[], key: string, by: 1 | -1) {
  const at = keys.indexOf(key);
  const other = keys[at + by];
  if (at < 0 || other === undefined) return keys;
  const next = [...keys];
  next[at] = other;
  next[at + by] = key;
  return next;
}
