// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { run, show, wait } from "../../parts/harness.tsx";
import { useInboxMessages } from "./messages.ts";
import { made } from "./testing.ts";

const shell = vi.hoisted(() => ({ notify: vi.fn(), app: true }));
vi.mock("../../shell/index.ts", () => ({
  notify: shell.notify,
  inApp: () => shell.app,
}));

const notice = { title: "Stuck", text: "What now?", path: "/inbox?item=1" };
let world = made();
let front = false;

function Hook() {
  useInboxMessages();
  return null;
}

async function listen() {
  show(
    <SessionContext value={world.session}>
      <Hook />
    </SessionContext>,
    person(["developer"]),
  );
  await wait();
}

const arrive = () => run(() => world.happened("decision"));

beforeEach(() => {
  start("/inbox");
  shell.notify.mockClear();
  shell.app = true;
  world = made();
  front = false;
  vi.spyOn(document, "hasFocus").mockImplementation(() => front);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it("shows what the server gives, once", async () => {
  await listen();
  expect(shell.notify).not.toHaveBeenCalled();
  world.server.notices = [{ notice }];
  await arrive();
  await arrive();
  expect(shell.notify.mock.calls).toEqual([[notice]]);
});

it("says whether the app is in front", async () => {
  await listen();
  front = true;
  await arrive();
  expect(world.server.asked.at(0)).toEqual({ front: false });
  expect(world.server.asked.at(-1)).toEqual({ front: true });
});

it("asks again when the quiet hours end", async () => {
  world.server.notices = [
    { againAt: new Date(Date.now() + 1200).toISOString() },
    { againAt: new Date(Date.now() + 1200).toISOString() },
    { notice },
  ];
  await listen();
  expect(shell.notify).not.toHaveBeenCalled();
  await run(() => new Promise((done) => setTimeout(done, 1500)));
  expect(shell.notify.mock.calls).toEqual([[notice]]);
});

it("goes on after a time without a connection", async () => {
  world.server.down = true;
  await listen();
  world.server.down = false;
  world.server.notices = [{ notice }];
  await arrive();
  expect(shell.notify).toHaveBeenCalledOnce();
});

it("takes nothing in a browser, where nothing can pop up", async () => {
  shell.app = false;
  await listen();
  await arrive();
  expect(world.server.asked).toEqual([]);
});
