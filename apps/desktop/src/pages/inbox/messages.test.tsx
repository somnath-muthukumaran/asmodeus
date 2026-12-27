// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { run, show, wait } from "../../parts/harness.tsx";
import { useInboxMessages } from "./messages.ts";
import { card, made, news, thing } from "./testing.ts";

const notify = vi.hoisted(() => vi.fn());
vi.mock("../../shell/index.ts", () => ({ notify }));

const one = thing("1", "Refunds");
let world = made();
let front = false;

function Hook() {
  useInboxMessages();
  return null;
}

async function listen(choice?: string) {
  if (choice) {
    localStorage.setItem(
      "asmodeus.prefs.p1",
      JSON.stringify({ desktop: choice }),
    );
  }
  show(
    <SessionContext value={world.session}>
      <Hook />
    </SessionContext>,
    person(["developer"]),
  );
  await wait();
}

const arrive = async () => {
  world.server.inbox = {
    cards: [
      card("old", "what", one),
      card("new", "stuck", one),
      card("theirs", "what", one, { waits: ["p2"] }),
    ],
    news: [
      news("merged", one),
      news("merged", thing("2", "B", { ownerId: "p2" })),
    ],
  };
  await run(() => world.happened("decision"));
};

beforeEach(() => {
  start("/inbox");
  notify.mockClear();
  world = made();
  world.server.inbox = { cards: [card("old", "what", one)], news: [] };
  front = false;
  vi.spyOn(document, "hasFocus").mockImplementation(() => front);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it("tells once about a new card, and not about what was there", async () => {
  await listen();
  expect(notify).not.toHaveBeenCalled();
  await arrive();
  await arrive();
  expect(notify.mock.calls).toEqual([
    [{ title: "Stuck", text: "Question new?", path: "/inbox?item=1" }],
  ]);
});

it("tells about updates of the person's things when all is chosen", async () => {
  await listen("all");
  await arrive();
  expect(notify.mock.calls.map(([m]) => m.title)).toEqual(["Stuck", "In main"]);
});

it("says nothing while the app is in front, also later", async () => {
  front = true;
  await listen("all");
  await arrive();
  front = false;
  await arrive();
  expect(notify).not.toHaveBeenCalled();
});

it("says nothing when none is chosen", async () => {
  await listen("none");
  await arrive();
  expect(notify).not.toHaveBeenCalled();
});
