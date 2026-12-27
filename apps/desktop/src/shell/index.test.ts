import { beforeEach, expect, test, vi } from "vitest";
import {
  type EngineState,
  notify,
  retryEngine,
  watchEngine,
  watchLinks,
} from "./index.ts";

const app = vi.hoisted(() => ({
  inside: true,
  invoke: vi.fn(),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
  unlisten: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => app.inside,
  invoke: app.invoke,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    name: string,
    heard: (event: { payload: unknown }) => void,
  ) => {
    app.listeners.set(name, heard);
    return app.unlisten;
  },
}));

beforeEach(() => {
  app.inside = true;
  app.invoke.mockReset();
  app.listeners.clear();
});

const settled = () => new Promise((done) => setTimeout(done));

test("shows the state now and each change", async () => {
  app.invoke.mockResolvedValue({ state: "starting" });
  const seen: EngineState[] = [];
  const end = watchEngine((state) => seen.push(state));
  await settled();
  app.listeners.get("engine")?.({
    payload: { state: "stopped", message: "No." },
  });
  expect(seen).toEqual([
    { state: "starting" },
    { state: "stopped", message: "No." },
  ]);
  end();
  await settled();
  expect(app.unlisten).toHaveBeenCalled();
});

test("an older answer does not replace a newer change", async () => {
  let answer: (state: EngineState) => void = () => {};
  app.invoke.mockReturnValue(
    new Promise((done) => {
      answer = done;
    }),
  );
  const seen: EngineState[] = [];
  watchEngine((state) => seen.push(state));
  await settled();
  app.listeners.get("engine")?.({
    payload: { state: "stopped", message: "No." },
  });
  answer({ state: "starting" });
  await settled();
  expect(seen).toEqual([{ state: "stopped", message: "No." }]);
});

test("gives the page of the link that started the app", async () => {
  app.invoke.mockResolvedValue(null);
  app.invoke.mockResolvedValueOnce("/tickets/T-1");
  const open = vi.fn();
  watchLinks(open);
  await settled();
  expect(app.invoke).toHaveBeenCalledWith("opened_link");
  expect(open).toHaveBeenCalledWith("/tickets/T-1");

  // A later one is taken from the app too, so it is not left for a reload.
  app.invoke.mockResolvedValueOnce("/tickets/T-2");
  app.listeners.get("link")?.({ payload: null });
  await settled();
  expect(open.mock.calls).toEqual([["/tickets/T-1"], ["/tickets/T-2"]]);
});

test("says so where there is no app", async () => {
  app.inside = false;
  const show = vi.fn();
  watchEngine(show)();
  watchLinks(show)();
  await retryEngine();
  const sent = await notify({ title: "a", text: "b", path: "/" });
  expect(show.mock.calls).toEqual([[{ state: "outside" }]]);
  expect(sent).toBe(false);
  expect(app.invoke).not.toHaveBeenCalled();
});

test("a test can name a server where there is no app", () => {
  app.inside = false;
  const state = { state: "ready", url: "http://127.0.0.1:1", secret: "x" };
  vi.stubGlobal("asmodeusTest", state);
  const show = vi.fn();
  watchEngine(show)();
  vi.stubGlobal("asmodeusTest", undefined);
  expect(show).toHaveBeenCalledWith(state);
});
