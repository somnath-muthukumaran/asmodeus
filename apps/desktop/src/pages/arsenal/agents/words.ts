// How the agents of an app work, in words, and the changes to them that are not
// saved yet.
import {
  type AgentDefault,
  type AgentSetup,
  type AgentVersion,
  type AiTeam,
  type AiTeamChange,
  agentDefaults,
  type Feature,
  type Me,
  type ModelChoice,
  type ModelChoices,
  type ModelSize,
  may,
  providerDefaults,
  type TeamAgent,
} from "@asmodeus/contracts";
import { whoCan } from "../../../app/words.ts";
import { modelName, providerName } from "../../running/rows.ts";

export const groups = [
  { name: "Before the build", agents: ["shaper", "designer", "planner"] },
  { name: "Build", agents: ["builder", "tester", "reviewer"] },
];

const stages: Record<string, string> = {
  shaper: "Brief and requirements",
  designer: "Screen map and screens",
  planner: "The split into tickets, and the plan of each ticket",
  builder: "Build and release",
  tester: "The tests before the build, and the proof after it",
  reviewer: "Review of documents and of code",
};

/** The skills that a stage always has, whatever is chosen here. */
const always: Record<string, string[]> = {
  shaper: ["discovery", "prd"],
  designer: ["map", "screens"],
  planner: ["slicing", "plan"],
  builder: ["build", "release"],
  tester: ["tests", "testing"],
  reviewer: ["review"],
};

/** The one of the six that an agent is, or is a copy of. */
export const baseOf = (agent: Pick<TeamAgent, "key" | "copyOf">) =>
  agentDefaults.agents.find(
    (one) => one.key === (agent.copyOf ?? agent.key),
  ) as AgentDefault;

export const day = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Work goes to it, or did until it was turned off. */
export const isAdded = (agent: Pick<TeamAgent, "state">) =>
  agent.state !== "draft";

export const stagesOf = (base: AgentDefault) => stages[base.key] ?? "";

export const sizes = agentDefaults.sizes;

export const sizeName = (size: string) =>
  size === "by_ticket"
    ? "As large as the ticket"
    : size === "one_above_writer"
      ? "One above the writer"
      : (sizes.find((one) => one.key === size)?.name ?? size);

export const efforts = [
  { value: "low", label: "Low", line: "Quick, for simple work" },
  { value: "medium", label: "Medium", line: "Thinks as long as it needs to" },
  { value: "high", label: "High", line: "Thinks longest, and costs more" },
] as const;

export const effortName = (effort: string) =>
  efforts.find((one) => one.value === effort)?.label ?? effort;

const skillOf = (key: string) =>
  agentDefaults.skills.find((one) => one.key === key);
export const skillName = (key: string) => skillOf(key)?.name ?? key;

/** All skills, those that the agent is born with first. */
export function skillsFor(base: AgentDefault) {
  const own = base.skills.map(skillOf).filter((one) => one !== undefined);
  const others = agentDefaults.skills.filter(
    (one) => !one.agent && !base.skills.includes(one.key),
  );
  return [...own, ...others].map((one) => ({
    ...one,
    always: one.alwaysForStage.some((stage) =>
      always[base.key]?.includes(stage),
    ),
  }));
}

const optional = agentDefaults.tools.filter(
  (one) => one.connected && one.default !== "always on",
);
export const usualTools = (base: AgentDefault) =>
  optional
    .filter((one) => one.everyAgent || one.agents.includes(base.key))
    .map((one) => one.name);

export const toolsFor = () =>
  agentDefaults.tools
    .filter((one) => one.connected)
    .map((one) => ({ ...one, always: one.default === "always on" }));

/** What a tool lets an agent do, said before it gets it. */
export const toolRisk = (name: string) =>
  name === "Package manager"
    ? "It can then add new parts of software, which come from the internet and run on this computer. Each new part still asks a person first."
    : "It can then write, run or reach more than it does now.";

/** How an agent works, with everything filled in. */
export type Full = {
  size: string;
  effort: string;
  skills: string[];
  tools: string[];
};
export function full(base: AgentDefault, setup: AgentSetup): Full {
  return {
    size: setup.size ?? base.size,
    effort: setup.effort ?? base.effort,
    skills: setup.skills ?? base.skills,
    tools: setup.tools ?? usualTools(base),
  };
}

const sameList = (one: string[], other: string[]) =>
  one.length === other.length && one.every((name) => other.includes(name));

/** Keeps only what differs from the agent that is built in. */
export function clean(base: AgentDefault, setup: AgentSetup): AgentSetup {
  const { size, effort, skills, tools } = setup;
  return {
    ...(size && size !== base.size && { size }),
    ...(effort && effort !== base.effort && { effort }),
    ...(skills && !sameList(skills, base.skills) && { skills }),
    ...(tools && !sameList(tools, usualTools(base)) && { tools }),
  };
}

export const sameSetup = (
  base: AgentDefault,
  one: AgentSetup,
  other: AgentSetup,
) => {
  const [a, b] = [full(base, one), full(base, other)];
  return (
    a.size === b.size &&
    a.effort === b.effort &&
    sameList(a.skills, b.skills) &&
    sameList(a.tools, b.tools)
  );
};

export const isChanged = (base: AgentDefault, setup: AgentSetup) =>
  !sameSetup(base, setup, {});

/** What differs between two setups, as "Effort High → Medium". */
export function difference(
  base: AgentDefault,
  before: AgentSetup,
  after: AgentSetup,
): string {
  const [was, now] = [full(base, before), full(base, after)];
  const said: string[] = [];
  if (was.size !== now.size) {
    said.push(`Model ${sizeName(was.size)} → ${sizeName(now.size)}`);
  }
  if (was.effort !== now.effort) {
    said.push(`Effort ${effortName(was.effort)} → ${effortName(now.effort)}`);
  }
  const lists = [
    [was.skills, now.skills, skillName],
    [was.tools, now.tools, (name: string) => name],
  ] as const;
  for (const [old, next, name] of lists) {
    const added = next.filter((one) => !old.includes(one)).map(name);
    const gone = old.filter((one) => !next.includes(one)).map(name);
    if (added.length) said.push(`Added ${added.join(", ")}`);
    if (gone.length) said.push(`Removed ${gone.join(", ")}`);
  }
  return said.join(". ");
}

/** The rows of the history, the newest first. The last is the built-in one. */
export function history(base: AgentDefault, versions: AgentVersion[]) {
  const rows = versions.map((version, at) => {
    const before = versions[at - 1]?.setup ?? {};
    const told =
      version.instructions !== versions[at - 1]?.instructions
        ? (version.note ?? "Instructions changed")
        : at === 0
          ? "Added"
          : "Turned on or off";
    return {
      number: version.number,
      setup: version.setup,
      instructions: version.instructions,
      byId: version.byId as string | undefined,
      at: version.at as string | undefined,
      text:
        version.restored === undefined
          ? [difference(base, before, version.setup), told]
              .filter(
                (one, i, both) => one && (i === 0 || version.note || !both[0]),
              )
              .join(". ")
          : version.restored === 0
            ? "Went back to the built-in setup"
            : `Went back to version ${version.restored}`,
    };
  });
  return [
    {
      number: 0,
      setup: {} as AgentSetup,
      instructions: undefined as string | undefined,
      byId: undefined,
      at: undefined,
      text: "As it is built in",
    },
    ...rows,
  ].reverse();
}

// What is collected before it is saved.

export type Draft = {
  /** What was saved when the first model was chosen, and what comes instead. */
  models?: { before: ModelChoices; after: ModelChoices };
  agents: Record<string, { revision: number; setup: AgentSetup }>;
};
export const nothing: Draft = { agents: {} };

const sameModel = (one?: ModelChoice, other?: ModelChoice) =>
  one?.provider === other?.provider && one?.model === other?.model;
const modelsChanged = ({ before, after }: NonNullable<Draft["models"]>) =>
  sizes.filter(({ key }) => !sameModel(before[key], after[key])).length;

export function withSetup(
  draft: Draft,
  agent: TeamAgent,
  setup: AgentSetup,
): Draft {
  const base = baseOf(agent);
  const { [agent.key]: old, ...others } = draft.agents;
  return {
    ...draft,
    agents: sameSetup(base, setup, agent.setup)
      ? others
      : {
          ...others,
          [agent.key]: {
            revision: old?.revision ?? agent.revision,
            setup: clean(base, setup),
          },
        },
  };
}

/** After an agent was saved in another place, its changes fit the new state. */
export function onto(draft: Draft, team: AiTeam, key: string): Draft {
  const old = draft.agents[key];
  const agent = team.agents.find((one) => one.key === key);
  return old && agent
    ? {
        ...draft,
        agents: {
          ...draft.agents,
          [key]: { ...old, revision: agent.revision },
        },
      }
    : draft;
}

export function withModel(
  draft: Draft,
  saved: ModelChoices,
  size: ModelSize,
  model: ModelChoice | undefined,
): Draft {
  const before = draft.models?.before ?? saved;
  const { [size]: _, ...others } = draft.models?.after ?? saved;
  const models = {
    before,
    after: { ...others, ...(model && { [size]: model }) },
  };
  const { models: __, ...rest } = draft;
  return modelsChanged(models) ? { ...rest, models } : rest;
}

export const countOf = ({ models, agents }: Draft) =>
  Object.keys(agents).length + (models ? modelsChanged(models) : 0);

/** Nobody knows beforehand what more or less effort costs. */
export const changesEffort = ({ agents }: Draft, team: AiTeam | undefined) =>
  !!team?.agents.some((agent) => {
    const next = agents[agent.key];
    const base = baseOf(agent);
    return (
      !!next && full(base, next.setup).effort !== full(base, agent.setup).effort
    );
  });

export const changeOf = ({ models, agents }: Draft): AiTeamChange => ({
  ...(models && { models }),
  agents: Object.entries(agents).map(([key, one]) => ({ key, ...one })),
});

// Models

export const keyOf = ({ provider, model }: ModelChoice) =>
  `${provider}\n${model}`;
export const choiceOf = (key: string): ModelChoice => {
  const [provider = "", model = ""] = key.split("\n");
  return { provider, model };
};

export const wordOf = ({ provider, model }: ModelChoice, technical: boolean) =>
  `${modelName(model, technical)} · ${providerName(provider)}`;

/** Who gets the code when this tool works. */
export function codeGoesTo(provider: string) {
  const by = providerDefaults.providers.find((one) => one.key === provider)?.by;
  return by && by !== "Open source"
    ? `Your code goes to ${by}`
    : "Your code goes to the company that runs this model";
}

/** The model that a size has now, or nothing while that is not known. */
export function modelFor(
  team: AiTeam,
  draft: Draft,
  size: ModelSize,
): ModelChoice | undefined {
  if (
    draft.models &&
    !sameModel(draft.models.before[size], draft.models.after[size])
  ) {
    return draft.models.after[size];
  }
  return team.work?.find((one) => one.size === size);
}

/** The agents whose work has this size. */
export function whoUses(team: AiTeam, draft: Draft, size: ModelSize): string {
  const names = team.agents
    .filter((agent) => {
      if (!isAdded(agent)) return false;
      const own = full(
        baseOf(agent),
        draft.agents[agent.key]?.setup ?? agent.setup,
      ).size;
      return (
        own === size ||
        (own === "by_ticket" && size !== "strong") ||
        (own === "one_above_writer" && size === "strong")
      );
    })
    .map((agent) => agent.name);
  if (size === "small") names.push("Asmodeus");
  return names.join(", ");
}

// Who may do what

const parts: { feature: Feature; name: string }[] = [
  { feature: "models", name: "models" },
  { feature: "skills", name: "skills" },
  { feature: "instr", name: "instructions" },
  { feature: "tools", name: "tools" },
];
const joined = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Said above the page to whoever may not change all that they see. */
export function mayText(me: Me): string | undefined {
  if (me.alone) return undefined;
  const seen = parts.filter(({ feature }) => may(me, feature, "view"));
  const fixed = seen.filter(({ feature }) => !may(me, feature, "edit"));
  if (!fixed.length) return undefined;
  const free = seen.filter((one) => !fixed.includes(one));
  // Those who may change each of them are often the same people.
  const by = new Map<string, string[]>();
  for (const { feature, name } of fixed) {
    const who = whoCan(me.access, feature, "edit");
    by.set(who, [...(by.get(who) ?? []), name]);
  }
  const others = [...by].map(
    ([who, what]) => `${who} can change ${joined(what)}.`,
  );
  return [
    free.length
      ? `You can change ${joined(free.map((one) => one.name))} here.`
      : "",
    ...others,
  ]
    .filter(Boolean)
    .join(" ");
}
