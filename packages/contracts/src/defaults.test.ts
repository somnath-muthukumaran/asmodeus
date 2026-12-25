import { describe, expect, it } from "vitest";
import {
  accessDefaults,
  agentDefaults,
  decisionDefaults,
  notificationDefaults,
  strategyDefaults,
  toolDefaults,
} from "./defaults.ts";
import { validator } from "./schema.ts";

const files = [
  ["AccessDefaults", accessDefaults],
  ["AgentDefaults", agentDefaults],
  ["DecisionDefaults", decisionDefaults],
  ["NotificationDefaults", notificationDefaults],
  ["StrategyDefaults", strategyDefaults],
  ["ToolDefaults", toolDefaults],
] as const;

describe("defaults", () => {
  it.each(files)("%s fits its schema", (name, value) => {
    const validate = validator(name);
    expect(validate(value), JSON.stringify(validate.errors)).toBe(true);
  });

  it.each(files)("%s refuses an unknown key", (name, value) => {
    expect(validator(name)({ ...value, extra: true })).toBe(false);
  });

  it("refuses a value outside a closed set", () => {
    const broken = structuredClone(accessDefaults);
    Object.assign(broken.features[0]?.default ?? {}, { admin: "all" });
    expect(validator("AccessDefaults")(broken)).toBe(false);
  });

  it("refuses a missing field", () => {
    const { events: _, ...broken } = notificationDefaults;
    expect(validator("NotificationDefaults")(broken)).toBe(false);
  });

  it("holds everything a new organisation starts with", () => {
    expect(accessDefaults.roles).toHaveLength(7);
    expect(accessDefaults.features).toHaveLength(19);
    expect(decisionDefaults.decisions).toHaveLength(19);
    expect(Object.keys(strategyDefaults.strategies)).toHaveLength(4);
    expect(agentDefaults.agents).toHaveLength(13);
    expect(agentDefaults.skills).toHaveLength(19);
    expect(agentDefaults.tools).toHaveLength(7);
    expect(notificationDefaults.events).toHaveLength(7);
  });
});
