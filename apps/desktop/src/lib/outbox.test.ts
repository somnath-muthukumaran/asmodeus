// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../app/api.ts";
import { newId, Outbox } from "./outbox.ts";

type Sent = { method: string; path: string; body: Record<string, unknown> };

/** A server that does each commandId once, and a wire that can break. */
let done: Map<string, unknown>;
let sent: Sent[];
let wire: "good" | "cut" | "answer lost";
let no: ApiError | undefined;
let idea = { title: "Refunds", revision: 1 };

const api = {
  async request(path: string, { method, body }: Sent) {
    sent.push({ method, path, body });
    if (wire === "cut") throw new TypeError("cut");
    if (no) throw no;
    let answer: unknown;
    if (method === "PATCH") {
      if (body.revision !== idea.revision) {
        if (wire === "answer lost") throw new TypeError("lost");
        throw new ApiError("conflict", "Somebody else saved first.", idea);
      }
      idea = { ...idea, ...body, revision: idea.revision + 1 };
      answer = idea;
    } else {
      const id = String(body.commandId);
      if (!done.has(id)) done.set(id, `${path} ${done.size + 1}`);
      answer = done.get(id);
    }
    if (wire === "answer lost") throw new TypeError("lost");
    return answer;
  },
} as unknown as Api;

const late = vi.fn();
let box: Outbox;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  late.mockReset();
  done = new Map();
  sent = [];
  wire = "good";
  no = undefined;
  idea = { title: "Refunds", revision: 1 };
  box = new Outbox(api, "p1", late);
  box.start();
});
afterEach(() => {
  box.end();
  vi.useRealTimers();
});

it("makes ids that the server takes", () => {
  const ids = Array.from({ length: 200 }, newId);
  expect(new Set(ids).size).toBe(200);
  for (const id of ids) {
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab]/);
    expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  }
});

it("answers, and keeps nothing", async () => {
  await expect(box.command("/ideas", { title: "a" }, "It")).resolves.toBe(
    "/ideas 1",
  );
  expect(localStorage).toHaveLength(0);
});

it.each(["cut", "answer lost"] as const)(
  "does a command once when the wire breaks: %s",
  async (how) => {
    wire = how;
    const answer = box.command("/ideas", { title: "a" }, "It");
    await vi.advanceTimersByTimeAsync(12_000);
    expect(box.size()).toBe(1);
    expect(sent.length).toBeGreaterThan(1);
    wire = "good";
    await box.flush();
    await expect(answer).resolves.toBe("/ideas 1");
    expect(done.size).toBe(1);
    expect(new Set(sent.map((s) => s.body.commandId)).size).toBe(1);
  },
);

it("does a change of fields once, and still sees a foreign one", async () => {
  wire = "answer lost";
  const mine = box.change("/ideas/1", { revision: 1, title: "New" }, "It");
  await vi.advanceTimersByTimeAsync(0);
  wire = "good";
  await box.flush();
  await expect(mine).resolves.toMatchObject({ title: "New", revision: 2 });
  await expect(
    box.change("/ideas/1", { revision: 1, title: "Old" }, "It"),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("says no once, and goes on with the next", async () => {
  no = new ApiError("out_of_date", "The card is older.");
  await expect(box.command("/a", {}, "It")).rejects.toBe(no);
  no = undefined;
  await expect(box.command("/b", {}, "It")).resolves.toBe("/b 1");
});

it("keeps the order in which things were done", async () => {
  wire = "cut";
  void box.command("/a", {}, "A");
  void box.command("/b", {}, "B");
  await vi.advanceTimersByTimeAsync(0);
  wire = "good";
  await box.flush();
  expect([...done.values()]).toEqual(["/a 1", "/b 2"]);
});

it("sends after a restart what had no answer, and says how it ended", async () => {
  wire = "answer lost";
  void box.command("/a", {}, "The note on PAY-131");
  await vi.advanceTimersByTimeAsync(0);
  box.end();
  wire = "good";
  const next = new Outbox(api, "p1", late);
  expect(new Outbox(api, "p2", late).size()).toBe(0);
  next.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(done.size).toBe(1);
  expect(late).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ what: "The note on PAY-131" }),
    undefined,
  );
  next.end();
});

it("remembers what was refused after a restart, once", async () => {
  wire = "answer lost";
  void box.command("/a", { text: "Hello" }, "Your message");
  await vi.advanceTimersByTimeAsync(0);
  box.end();
  wire = "good";
  no = new ApiError("invalid", "Too long.");
  const next = new Outbox(api, "p1", late);
  next.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(next.size()).toBe(0);
  const hello = (body: Record<string, unknown>) => body.text === "Hello";
  // Also when the app is closed once more before anybody asks.
  const last = new Outbox(api, "p1", late);
  expect(last.wasRefused((body) => body.text === "Other")).toBe(false);
  expect(last.wasRefused(hello)).toBe(true);
  expect(last.wasRefused(hello)).toBe(false);
  next.end();
});

it("waits for a server behind a proxy, and for a new session", async () => {
  for (const reason of [
    new ApiError(undefined, "The server answered 502."),
    new ApiError("not_signed_in", "Sign in again."),
  ]) {
    no = reason;
    const answer = box.command("/a", {}, "It");
    await vi.advanceTimersByTimeAsync(0);
    expect(box.size()).toBe(1);
    no = undefined;
    await box.flush();
    await answer;
  }
});
