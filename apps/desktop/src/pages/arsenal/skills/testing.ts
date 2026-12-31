// The built-in skills as a server lists them, for the tests.
import { agentDefaults, type SkillLine } from "@asmodeus/contracts";

const stages: Record<string, string[]> = {
  shaper: ["discovery", "prd"],
  designer: ["map", "screens"],
  planner: ["slicing", "plan"],
  builder: ["build", "release"],
  tester: ["tests", "testing"],
  reviewer: ["review"],
};

export const builtIn = (): SkillLine[] =>
  agentDefaults.skills
    .filter((one) => !one.agent)
    .map(({ key, name, about, when, alwaysForStage }) => {
      const always = Object.keys(stages).filter((agent) =>
        alwaysForStage.some((stage) => stages[agent]?.includes(stage)),
      );
      return {
        key,
        name,
        about,
        when,
        source: "built_in" as const,
        state: "in_use" as const,
        revision: 0,
        always,
        agents: agentDefaults.agents
          .filter((one) => always.includes(one.key) || one.skills.includes(key))
          .map((one) => one.key),
        uses: 0,
        finished: 0,
      };
    });
