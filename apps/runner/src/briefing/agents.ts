import type { AgentToChoose } from "@asmodeus/contracts";

/** The own agents of a team, one on each line. */
export const toChooseFrom = (agents: AgentToChoose[]) =>
  agents
    .map(
      (one) =>
        `- ${one.key}: “${one.name}”, a copy of the ${one.copyOf}. It is meant for: ${one.when}`,
    )
    .join("\n");
