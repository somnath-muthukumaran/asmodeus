// @vitest-environment jsdom
import type { Event } from "@asmodeus/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Api, ApiError } from "../app/api.ts";
import { ActButton } from "../parts/ActButton.tsx";
import { connectionOf } from "./connection.ts";
import type { Outbox } from "./outbox.ts";
import { type Session, SessionContext, useLoaded } from "./session.ts";

let answer: unknown;
let asked: string[];
let hear: (event?: Event) => void;

const session = (): Session => ({
  api: {
    request: async (path: string) => {
      asked.push(path);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  } as unknown as Api,
  connection: { state: "online" },
  outbox: {} as Outbox,
  listen: (one) => {
    hear = one;
    return () => {};
  },
  last: new Map(),
});

function List() {
  const { data, error, loading, old } = useLoaded<string[]>("/ideas", ["idea"]);
  return (
    <p>
      {loading ? "loading" : (error ?? data?.join())}
      {old && " (old)"}
    </p>
  );
}

const rest = (ms = 0) =>
  act(() => new Promise<void>((done) => setTimeout(done, ms)));
const text = () => document.body.textContent;

beforeEach(() => {
  asked = [];
  answer = ["one"];
});
afterEach(cleanup);

it("reads again only for its own kind of event, and once for many", async () => {
  render(
    <SessionContext value={session()}>
      <List />
    </SessionContext>,
  );
  expect(text()).toBe("loading");
  await rest();
  expect(text()).toBe("one");
  answer = ["one", "two"];
  hear({ object: "ticket" } as Event);
  await rest(150);
  expect(asked).toHaveLength(1);
  for (let n = 0; n < 5; n++) hear({ object: "idea" } as Event);
  await rest(150);
  expect(asked).toHaveLength(2);
  expect(text()).toBe("one,two");
  // After a break nobody knows what was missed.
  hear();
  await rest(150);
  expect(asked).toHaveLength(3);
});

it("shows what was loaded last without a server, also on a page that comes back", async () => {
  const same = session();
  const page = (
    <SessionContext value={same}>
      <List />
    </SessionContext>
  );
  const first = render(page);
  await rest();
  first.unmount();
  answer = new TypeError("cut");
  render(page);
  expect(text()).toBe("one");
  await rest();
  expect(text()).toBe("one (old)");
});

it("does not keep what the person may no longer see", async () => {
  render(
    <SessionContext value={session()}>
      <List />
    </SessionContext>,
  );
  await rest();
  answer = new ApiError("not_allowed", "Your role does not see ideas.");
  hear();
  await rest(150);
  expect(text()).toBe("Your role does not see ideas.");
});

it("a button that has to wait says until when", () => {
  const shown = (online: boolean, server: boolean, alone: boolean) => {
    const connection = connectionOf({ online, server, alone });
    render(
      <SessionContext value={{ ...session(), connection }}>
        <ActButton>Yes, merge it</ActButton>
      </SessionContext>,
    );
    const button = screen.getByRole("button") as HTMLButtonElement;
    const said = [button.disabled, text()];
    cleanup();
    return said;
  };
  expect(shown(true, true, false)).toEqual([false, "Yes, merge it"]);
  expect(shown(false, true, true)).toEqual([false, "Yes, merge it"]);
  expect(shown(true, false, false)).toEqual([
    true,
    "Yes, merge itPossible again when the server answers",
  ]);
  expect(shown(false, false, false)[1]).toContain("when you are online");
});
