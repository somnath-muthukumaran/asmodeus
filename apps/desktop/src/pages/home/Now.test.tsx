// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { useLastVisit, useVisit } from "../../lib/visit.ts";
import { show, wait } from "../../parts/harness.tsx";
import { card, thing } from "../inbox/testing.ts";
import { Home } from "./Home.tsx";
import { made, today } from "./testing.ts";

let world = made();
const minutes = (n: number) => n * 60_000;
const before = new Date(today.getTime() - minutes(600)).toISOString();
const visited = () =>
  localStorage.setItem(
    "asmodeus.visit.p1",
    JSON.stringify({ seen: today.getTime(), before: Date.parse(before) }),
  );
const since = (value: object) => {
  world.server.answers[`/last-visit?from=${encodeURIComponent(before)}`] =
    value;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(today);
  localStorage.clear();
  start("/");
  world = made();
});
afterEach(() => {
  vi.useRealTimers();
});

async function open() {
  show(
    <SessionContext value={world.session}>
      <Home />
    </SessionContext>,
    person(["developer"]),
  );
  await wait();
  await wait();
}
const text = () => document.body.textContent ?? "";

it("says what works, what was done and what it cost", async () => {
  visited();
  since({ done: 2, usd: 1.2 });
  world.server.decisions = 1;
  world.server.agents = 3;
  await open();
  screen.getByRole("button", { name: "1 decision waits in Inbox" });
  screen.getByText(
    "3 agents work by themselves · Since your last visit: 2 done, $1.20 spent",
  );
});

it("says when a part has no known price, and nothing of money without the right", async () => {
  visited();
  since({ done: 0, usd: 0, notKnown: true });
  await open();
  expect(text()).toContain("Since your last visit: work without a known price");
  expect(text()).not.toContain("$");
});

it("says nothing about a last visit in the first one", async () => {
  world.server.agents = 1;
  await open();
  screen.getByText("1 agent works by itself · Nothing waits for you");
  expect(text()).not.toContain("last visit");
});

it("shows the most urgent decision with its reason, and leads to it", async () => {
  const at = (n: number) => ({
    openedAt: new Date(today.getTime() - minutes(n)).toISOString(),
  });
  world.server.answers["/inbox"] = {
    cards: [
      { ...card("c1", "accept", thing("1", "Refunds")), ...at(500) },
      {
        ...card("c2", "stuck", thing("2", "Mail"), {
          question: "How should it go on?",
          reason: "Three tries did not pass.",
        }),
        ...at(5),
      },
    ],
    news: [],
  };
  world.server.decisions = 2;
  await open();
  // What stops the work comes before what waits longer.
  screen.getByRole("heading", { name: "Work is stopped" });
  expect(text()).toContain("Three tries did not pass.");
  expect(text()).not.toContain("Refunds");
  await userEvent.click(
    screen.getByRole("button", { name: /How should it go on/ }),
  );
  expect(location.pathname + location.search).toBe("/inbox?item=2");
});

it("ends a visit after half an hour away", async () => {
  let last: string | undefined;
  const front = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  function App() {
    useVisit("p9");
    last = useLastVisit("p9");
    return null;
  }
  render(<App />);
  const pass = (n: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(minutes(n));
    });
  const back = () =>
    act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
  await pass(45);
  expect(last).toBeUndefined();
  front.mockReturnValue(false);
  await pass(20);
  front.mockReturnValue(true);
  await back();
  expect(last).toBeUndefined();
  const left = Date.now();
  front.mockReturnValue(false);
  await pass(40);
  expect(last).toBeUndefined();
  front.mockReturnValue(true);
  await back();
  expect(last).toBe(new Date(left).toISOString());
  front.mockRestore();
});
