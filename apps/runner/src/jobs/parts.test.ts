import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reachOfCheck } from "./index.ts";
import { createPlaces, freeMemory, memoryForCopy, tooMany } from "./places.ts";
import { openState } from "./state.ts";

describe("places", () => {
  let time = 0;
  let memory = memoryForCopy;
  const make = () => {
    time = 0;
    memory = memoryForCopy;
    return createPlaces({
      most: 8,
      now: () => time,
      memory: async () => memory,
    });
  };

  it("depend on the memory, but one copy always may run", async () => {
    const places = make();
    expect(await places.free(3)).toBe(true);
    expect(await places.free(8)).toBe(false);
    memory--;
    expect(await places.free(3)).toBe(false);
    expect(await places.free(0)).toBe(true);
    expect(await freeMemory()).toBeGreaterThan(0);
  });

  it("are halved by “too many requests”, for this tool only, and grow again", () => {
    const places = make();
    for (let n = 0; n < 8; n++)
      expect(places.enter(`${n}`, "claude")).toBe(true);
    expect(places.enter("9", "claude")).toBe(false);
    places.refused("claude", "429");
    expect(places.limit("claude")).toBe(4);
    expect(places.limit("codex")).toBe(8);
    for (let n = 0; n < 8; n++) places.leave(`${n}`);
    expect(places.enter("a", "claude")).toBe(false);
    expect(places.enter("a", "codex")).toBe(true);
    time += 60_000;
    for (const id of ["b", "c", "d", "e"])
      expect(places.enter(id, "claude")).toBe(true);
    expect(places.enter("f", "claude")).toBe(false);
    time += 10 * 60_000;
    expect(places.enter("f", "claude")).toBe(true);
    places.refused("claude", "429");
    expect(places.limit("claude")).toBe(2);
    time += 61_000;
    expect(places.limit("claude")).toBe(2);
    time += 80 * 60_000;
    expect(places.limit("claude")).toBe(8);
  });

  it("never go below one", () => {
    const places = make();
    places.enter("a", "codex");
    for (let n = 0; n < 5; n++) places.refused("codex", "Overloaded");
    expect(places.limit("codex")).toBe(1);
  });

  it("know the words of the tools", () => {
    for (const text of [
      "429 Too Many Requests",
      "rate_limit_error",
      "Usage limit reached",
      "Overloaded",
    ])
      expect(tooMany(text)).toBe(true);
    for (const text of ["The service ended.", "Line 4291 is wrong"])
      expect(tooMany(text)).toBe(false);
  });
});

it("a check of a tool reaches nothing, and a job without a word does not start", () => {
  const closed = {
    readOnly: [],
    toolchains: [],
    internet: "none",
    protectedFiles: [],
  };
  // The folders that the check and the list of models use.
  expect(reachOfCheck("/data", "/data/checks/1/folder")).toEqual(closed);
  expect(reachOfCheck("/data", "/data/asking/1/folder")).toEqual(closed);
  expect(reachOfCheck("/data", "/data/work/1/work/web")).toBeUndefined();
});

describe("the state on the disk", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "jobs-state-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("is there again after a restart, and only for this person", async () => {
    const state = await openState(dir);
    await Promise.all(
      ["a", "b"].map((id) =>
        state.change((s) => {
          s.working[id] = { given: {} as never, dir: id, usage: [] };
        }),
      ),
    );
    expect(Object.keys((await openState(dir)).now().working)).toEqual([
      "a",
      "b",
    ]);
    expect((await stat(join(dir, "jobs.json"))).mode & 0o777).toBe(0o600);
  });

  it("does not count what could not be written", async () => {
    const state = await openState(dir);
    await rm(dir, { recursive: true });
    const change = () =>
      state.change((s) => {
        s.working.a = { given: {} as never, dir: "a", usage: [] };
      });
    await expect(change()).rejects.toThrow();
    expect(state.now().working).toEqual({});
  });

  it("is not thrown away when it cannot be read", async () => {
    await writeFile(join(dir, "jobs.json"), "{ half");
    await expect(openState(dir)).rejects.toThrow();
    expect(await readFile(join(dir, "jobs.json"), "utf8")).toBe("{ half");
  });
});
