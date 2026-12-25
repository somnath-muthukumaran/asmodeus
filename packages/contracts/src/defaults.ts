import access from "../defaults/access.json" with { type: "json" };
import agents from "../defaults/agents.json" with { type: "json" };
import decisions from "../defaults/decisions.json" with { type: "json" };
import notifications from "../defaults/notifications.json" with {
  type: "json",
};
import providers from "../defaults/providers.json" with { type: "json" };
import strategies from "../defaults/strategies.json" with { type: "json" };
import tools from "../defaults/tools.json" with { type: "json" };
import type { components } from "./types.gen.ts";

type Schemas = components["schemas"];

// JSON imports lose the literal values, so these are casts. A test checks each file against its schema.
export const accessDefaults = access as Schemas["AccessDefaults"];
export const agentDefaults = agents as Schemas["AgentDefaults"];
export const decisionDefaults = decisions as Schemas["DecisionDefaults"];
export const notificationDefaults =
  notifications as Schemas["NotificationDefaults"];
export const providerDefaults = providers as Schemas["ProviderDefaults"];
export const strategyDefaults = strategies as Schemas["StrategyDefaults"];
export const toolDefaults = tools as Schemas["ToolDefaults"];
