import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { checkStep, type Step, states } from "./states.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

type Case = Step & { error?: string };
const cases: Case[] = JSON.parse(read("testdata/steps.json"));
const api = parse(read("openapi.yaml"));

describe("checkStep", () => {
  it.each(cases)("$object: $from to $to, $skipped", ({ error, ...step }) => {
    expect(checkStep(step)).toBe(error);
  });

  it("has two allowed and two refused cases for each object", () => {
    for (const object of Object.keys(states)) {
      const own = cases.filter((c) => c.object === object);
      expect(own.filter((c) => c.error).length, object).toBeGreaterThan(1);
      expect(own.filter((c) => !c.error).length, object).toBeGreaterThan(1);
    }
  });
});

describe("states", () => {
  const objects = Object.entries(states);

  it("names a finished ticket that stays on its own branch", () => {
    expect(states.ticket.states.ready_to_release?.nameOnOwnBranch).toBe(
      "Finished, on its own branch",
    );
  });

  it("covers the same objects as the API", () => {
    expect(api.components.schemas.StateObject.enum).toEqual(
      Object.keys(states),
    );
  });

  it.each(objects)("%s matches the API", (object, machine) => {
    const pascal = object.replace(/(^|_)(\w)/g, (_, __, c) => c.toUpperCase());
    const schema = `${pascal}State`;
    expect(api.components.schemas[schema].enum).toEqual(
      Object.keys(machine.states),
    );
  });

  it.each(objects)("%s reaches every state", (_, machine) => {
    const reached = new Set(machine.start);
    for (const key of reached) {
      const state = machine.states[key];
      expect(state, key).toBeDefined();
      for (const next of state?.next ?? []) reached.add(next);
    }
    expect([...reached].sort()).toEqual(Object.keys(machine.states).sort());
  });
});
