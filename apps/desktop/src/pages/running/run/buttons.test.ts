import type { RunRow } from "@asmodeus/contracts";
import { describe, expect, it } from "vitest";
import {
  type Buttons,
  buttonsFor,
  type Facts,
  type Rights,
} from "./buttons.ts";

const all: Rights = {
  steer: true,
  takeOver: true,
  cancel: true,
  pauseAll: true,
  steerIdea: true,
};
const none: Rights = {
  steer: false,
  takeOver: false,
  cancel: false,
  pauseAll: false,
  steerIdea: false,
};
const facts = (state: RunRow["state"], part: Partial<Facts> = {}): Facts => ({
  state,
  task: "open",
  pausedAt: "own",
  withMe: true,
  ...part,
});

const table: [RunRow["state"], Partial<Facts>, Buttons][] = [
  ["waiting_to_start", {}, { main: "pause", stop: true }],
  ["working", {}, { main: "pause", stop: true, takeOver: true }],
  ["stuck", {}, { stop: true, takeOver: true }],
  ["waiting", {}, { stop: true, takeOver: true }],
  ["paused", {}, { main: "continue", stop: true, takeOver: true }],
  ["interrupted", {}, { main: "pause", stop: true, takeOver: true }],
  ["stopped", { task: "stopped" }, { main: "start_again" }],
  ["with_person", {}, { handBack: true }],
  ["finished", {}, {}],
];

describe("the buttons of each state", () => {
  it.each(table)("%s, with every right", (state, part, wanted) => {
    expect(buttonsFor(facts(state, part), all)).toEqual(wanted);
  });

  it.each(table)("%s, without a right", (state, part, wanted) => {
    // Who has a task in their hands may always give it back.
    expect(buttonsFor(facts(state, part), none)).toEqual(
      wanted.handBack ? { handBack: true } : {},
    );
  });

  it("gives each right its own buttons", () => {
    const only = (right: keyof Rights) =>
      buttonsFor(facts("working"), { ...none, [right]: true });
    expect(only("steer")).toEqual({ main: "pause" });
    expect(only("takeOver")).toEqual({ takeOver: true });
    expect(only("cancel")).toEqual({ stop: true });
  });

  it("offers no stop without an open task", () => {
    for (const [state] of table) {
      for (const task of ["none", "done", "stopped", undefined] as const) {
        expect(buttonsFor(facts(state, { task }), all).stop).toBeUndefined();
      }
    }
  });

  it("continues where the pause is", () => {
    const at = (pausedAt: Facts["pausedAt"], may = all) =>
      buttonsFor(facts("paused", { pausedAt }), may).main;
    expect(at("all")).toBe("continue_all");
    expect(at("all", { ...all, pauseAll: false })).toBeUndefined();
    expect(at("idea")).toBe("continue_idea");
    expect(at("idea", { ...all, steerIdea: false })).toBeUndefined();
    expect(at("ticket")).toBe("continue_ticket");
    expect(at(undefined)).toBeUndefined();
  });

  it("starts nothing again unless the task itself is stopped", () => {
    for (const task of ["none", "open", "done"] as const) {
      expect(buttonsFor(facts("stopped", { task }), all)).toEqual({});
    }
  });

  it("hands back only what the person has", () => {
    expect(buttonsFor(facts("with_person", { withMe: false }), all)).toEqual(
      {},
    );
  });
});
