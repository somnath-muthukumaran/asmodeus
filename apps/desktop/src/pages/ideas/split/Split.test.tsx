// @vitest-environment jsdom
import type { InboxCard, Ticket } from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { show, wait } from "../../../parts/harness.tsx";
import { card, idea, made, people, ticket } from "../../tickets/testing.ts";
import { document } from "../../tickets/ticket/testing.ts";
import { Split } from "./Split.tsx";

const lead = person(["lead"]);
const developer = person(["developer"], { id: "p9" });
const alone = person(["owner"], { alone: true });
const tickets: Ticket[] = [
  ticket(1, {
    title: "Ledger",
    state: "ready_for_plan",
    covers: { points: [1], screenIds: [] },
    range: { low: 6, high: 8 },
  }),
];
const asks = (more: Partial<InboxCard["decision"]> = {}): InboxCard => {
  const one = card("c1", "i7", [lead.person.id]);
  return {
    ...one,
    decision: {
      ...one.decision,
      itemKind: "idea",
      rule: "each role signs",
      mayDecide: ["product", "lead"],
      ...more,
    },
  };
};

let world: ReturnType<typeof made>;
let range: { low: number; high: number } | undefined;
afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  world = made();
  range = { low: 25, high: 35 };
  const { api } = world.session;
  const read = api.request;
  Object.assign(api, {
    request: async (path: string, init?: object) =>
      path.startsWith("/costs/estimate") ? { range } : read(path, init),
  });
});

async function open(
  more: Partial<Parameters<typeof Split>[0]> = {},
  who = lead,
) {
  start("/ideas/IDEA-7?tab=tickets");
  show(
    <SessionContext value={world.session}>
      <Split
        idea={{ ...idea(7), state: "split", limit: 45 }}
        tickets={tickets}
        documents={[
          document("r", {
            type: "requirements",
            points: [{ number: 1, text: "Amounts agree" }],
          }),
        ]}
        screens={[]}
        app={undefined}
        card={undefined}
        people={people}
        at={undefined}
        {...more}
      />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
}
const text = () => window.document.body.textContent ?? "";
const decide = () => screen.queryByRole("button", { name: "Decide" });

it("shows the price and the limit, the groups and what is covered", async () => {
  await open();
  expect(text()).toContain("1 ticket · all 1 points and screens covered");
  expect(text()).toContain("$25 to $35, at most $45");
  expect(text()).toContain("Can start now · 1");
  const grid = screen.getByRole("table");
  within(grid).getByText("1. Amounts agree");
  within(grid).getByText("Covers");
  await userEvent.click(screen.getByRole("button", { name: "GA-1 Ledger" }));
  expect(location.pathname).toBe("/tickets/GA-1");
});

it("says where it stands: proposed, signed by one, made again", async () => {
  await open();
  expect(text()).toContain("Proposed");
  cleanup();
  await open({
    card: asks({
      state: "signed_by_one",
      signatures: [
        { personId: "p2", role: "product", at: "2026-03-09T10:00:00Z" },
      ] as never,
    }),
  });
  expect(text()).toContain("Kim Sand signed");
  expect(decide()).not.toBeNull();
  cleanup();
  await open({ card: asks() }, developer);
  expect(decide()).toBeNull();
  cleanup();
  await open({ card: asks() }, alone);
  expect(text()).toContain("Waits for your yes");
  cleanup();
  await open({ at: "Being made again. An agent works on it" });
  expect(text()).toContain("Being made again.");
});

it("names what no ticket does", async () => {
  await open({
    screens: [{ id: "S1", name: "Alert", change: "new", why: "" }],
  });
  expect(text()).toContain("Nothing builds “Screen: Alert”.");
  within(screen.getByRole("table")).getByText("No ticket");
});

it("shows no price while none is known", async () => {
  range = undefined;
  await open();
  expect(text()).not.toContain("at most");
});
