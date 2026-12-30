import type { ConnectionReport, ConnectionWork } from "@asmodeus/contracts";
import { expect, test, vi } from "vitest";
import { Away, Refused } from "../jobs/server.ts";
import { createConnect, type Handle } from "./loop.ts";

const work = (id: string, does: ConnectionWork["do"]): ConnectionWork => ({
  id,
  from: "~/shop",
  do: does,
  repositories: [],
});

function server(takes: ConnectionWork[]) {
  const reports: ConnectionReport[] = [];
  const fail: Error[] = [];
  return {
    takes,
    reports,
    fail,
    async takeConnection() {
      return takes.shift();
    },
    async reportConnection(_: string, one: ConnectionReport) {
      const error = fail.shift();
      if (error) throw error;
      reports.push(one);
    },
  };
}

test("waits for a server that is away", async () => {
  const made = server([work("a", "look")]);
  made.fail.push(new Away("x"), new Away("x"));
  const connect = createConnect({
    server: made,
    idle: 5,
    handle: async (_, { report }) => report({ found: [] }),
  });
  await vi.waitFor(() => expect(made.reports).toEqual([{ found: [] }]));
  await connect.close();
});

test("a refused report and a stop end the work", async () => {
  const ended: string[] = [];
  const handle: Handle = async (one, { signal, report }) => {
    if (one.do !== "start") return;
    signal.addEventListener("abort", () => ended.push(one.id));
    for (;;) {
      await report({ problem: one.id });
      await new Promise((done) => setTimeout(done, 5));
      signal.throwIfAborted();
    }
  };
  const made = server([work("a", "start")]);
  made.fail.push(new Refused("not_found", "Gone."));
  const connect = createConnect({ server: made, idle: 5, handle });
  await vi.waitFor(() => expect(ended).toEqual(["a"]));
  made.takes.push(work("b", "start"));
  await vi.waitFor(() => expect(made.reports.length).toBeGreaterThan(0));
  made.takes.push(work("b", "stop"));
  await vi.waitFor(() => expect(ended).toEqual(["a", "b"]));
  await connect.close();
});

test("what goes wrong is said in plain words", async () => {
  const made = server([work("a", "look")]);
  const connect = createConnect({
    server: made,
    idle: 5,
    handle: async () => {
      throw new Error("secret details");
    },
  });
  await vi.waitFor(() =>
    expect(made.reports).toEqual([
      { problem: "Something went wrong on this computer." },
    ]),
  );
  await connect.close();
});

test("rules are not held back by an app that is running", async () => {
  const done: string[] = [];
  const made = server([work("a", "start")]);
  const connect = createConnect({
    server: made,
    idle: 5,
    handle: async (one, { signal }) => {
      done.push(one.do);
      if (one.do === "start")
        await new Promise((end) => signal.addEventListener("abort", end));
    },
  });
  await vi.waitFor(() => expect(done).toEqual(["start"]));
  made.takes.push(work("a", "add_rules"));
  await vi.waitFor(() => expect(done).toEqual(["start", "add_rules"]));
  await connect.close();
});
