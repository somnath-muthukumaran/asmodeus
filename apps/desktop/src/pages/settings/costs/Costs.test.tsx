// @vitest-environment jsdom
import type {
  CostOverview,
  CostRow,
  CostSum,
  Me,
  UsagePanel,
} from "@asmodeus/contracts";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person, table } from "../../../app/testserver.ts";
import { connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { frame, show, wait } from "../../../parts/harness.tsx";
import * as shell from "../../../shell/index.ts";
import { Costs } from "./Costs.tsx";
import { monthLine, noteOf, tableFile, viewOf } from "./words.ts";

const sum = (usd: number, notKnown = 0): CostSum => ({
  usd,
  countsAs: usd + notKnown,
  lines: 2,
  notKnown,
  coveredByPlan: 0,
  input: 0,
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
});
const row = (key: string, usd: number, more: Partial<CostRow> = {}) => ({
  key,
  name: `Name ${key}`,
  tickets: 2,
  workedOut: false,
  sum: sum(usd),
  ...more,
});
const overview = (rows: CostRow[], part = {}): CostOverview => ({
  today: sum(14.2),
  week: sum(30),
  month: sum(88.8),
  sum: sum(rows.reduce((all, one) => all + one.sum.usd, 0)),
  limit: 400,
  day: "2026-12-22",
  rows,
  ...part,
});

const byApp = () =>
  overview([
    row("a1", 88.4, { name: "Payments", limit: 300 }),
    row("a2", 0.4, { name: "Partners", tickets: 1 }),
    row("", 0, { name: undefined as never }),
  ]);
const byTicket = () =>
  overview([row("t1", 88.4, { name: "Export", number: "PAY-3" })]);

const owner = person(["owner"]);

function made(state: "online" | "offline" = "online") {
  const server = {
    sent: [] as { method: string; path: string; body?: unknown }[],
    asked: [] as string[],
    data: undefined as CostOverview | undefined,
    over: false,
    at: undefined as string | undefined,
    broken: false,
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (method === "GET") server.asked.push(path);
      else server.sent.push({ method, path, ...(body ? { body } : {}) });
      if (server.broken) throw new ApiError("internal", "It broke.");
      if (path === "/costs/request") {
        if (method === "PUT") server.at = "2026-12-22T00:00:00Z";
        if (method === "DELETE") server.at = undefined;
        return server.at ? { at: server.at } : {};
      }
      if (path === "/usage")
        return { month: { over: server.over } } as Partial<UsagePanel>;
      if (path === "/apps")
        return [
          { id: "a1", name: "Payments", archived: false },
          { id: "a2", name: "Partners", archived: true },
        ];
      if (path.startsWith("/costs/overview"))
        return (
          server.data ?? (path.includes("by=ticket") ? byTicket() : byApp())
        );
      return body;
    },
  } as unknown as Api;
  const session: Session = {
    api,
    connection:
      state === "online"
        ? { state }
        : connectionOf({ online: false, server: false, alone: false }),
    outbox: new Outbox(api, "p1", () => {}),
    listen: () => () => {},
    last: new Map(),
  };
  return {
    server,
    open: (me: Me = owner) =>
      show(
        <SessionContext value={session}>
          <Costs />
        </SessionContext>,
        me,
      ),
  };
}

beforeEach(() => history.replaceState(null, "", "/settings/costs"));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows the month by app, with shares, sums and limits", async () => {
  made().open();
  await screen.findByRole("radio", {
    name: "This month $88.80 $311.20 left of $400",
    checked: true,
  });
  screen.getByRole("radio", { name: "Today $14.20 Tuesday, 22 Dec" });
  const rows = screen.getAllByRole("row").map((one) => one.textContent);
  expect(rows).toEqual([
    "AppShareAmountLimit a month",
    "Payments2 tickets100%$88.40$300",
    "Partners1 ticket<1%$0.40None",
    "In no app2 tickets0%$0.00",
    "Everything$88.80$400",
  ]);
  // An archived app is only read.
  expect(screen.queryByRole("button", { name: /^Limit of Partners/ })).toBe(
    null,
  );
});

it("opens an app as its tickets, and a ticket as its page", async () => {
  const { server, open } = made();
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByRole("button", { name: "Payments" }));
  await user.click(await screen.findByRole("button", { name: "Export" }));
  expect(frame.address).toBe("/tickets/PAY-3");
  expect(server.asked).toContain(
    "/costs/overview?period=month&by=ticket&appId=a1",
  );
});

it("takes the filter away", async () => {
  history.replaceState(null, "", "/settings/costs?by=ticket&app=a1");
  made().open();
  await screen.findByText("Only Payments");
  screen.getByRole("row", { name: /^Payments \$88\.40$/ });
  await userEvent.click(screen.getByRole("button", { name: "Show all apps" }));
  await screen.findByRole("row", { name: /^Everything/ });
  expect(frame.address).toBe("/settings/costs?period=month&by=ticket");
});

it("sets, takes away and brings back a limit", async () => {
  const { server, open } = made();
  const user = userEvent.setup();
  open();
  await user.click(
    await screen.findByRole("button", {
      name: "Limit of Payments: $300. Change",
    }),
  );
  const field = screen.getByRole("spinbutton", { name: "Dollars a month" });
  await user.clear(field);
  await user.type(field, "250");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(server.sent.at(-1)).toEqual({
      method: "PUT",
      path: "/costs/limits",
      body: { appId: "a1", monthUSD: 250 },
    }),
  );
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() =>
    expect(server.sent.at(-1)?.body).toEqual({ appId: "a1", monthUSD: 300 }),
  );
  await user.click(
    screen.getByRole("button", {
      name: "Limit of the organisation: $400. Change",
    }),
  );
  await user.click(screen.getByRole("button", { name: "No limit" }));
  await waitFor(() => expect(server.sent).toHaveLength(3));
  expect(server.sent[2]?.body).toEqual({});
});

it("shows limits to who may not change them, as text", async () => {
  made().open(person(["lead"]));
  await screen.findByRole("row", { name: /^Payments/ });
  expect(screen.queryByRole("button", { name: /^Limit/ })).toBeNull();
});

it("saves the table as it is shown", async () => {
  const save = vi.spyOn(shell, "saveText").mockResolvedValue(true);
  made().open();
  await screen.findByRole("row", { name: /^Payments/ });
  await userEvent.click(screen.getByRole("button", { name: "Download table" }));
  expect(save.mock.calls[0]?.[0]).toBe("costs-december.csv");
  expect(save.mock.calls[0]?.[1].split("\r\n")).toEqual([
    '"App","Share in %","Amount in USD","Runs without a known price","Limit a month in USD"',
    '"Payments","99.55","88.4","0","300"',
    '"Partners","0.45","0.4","0",""',
    '"In no app","0","0","0",""',
    '"Everything","100","88.8","0","400"',
    "",
  ]);
});

it("hides amounts, and asks those who can open them", async () => {
  const { server, open } = made();
  const user = userEvent.setup();
  const { container } = open(person(["developer"]));
  await screen.findByText("Your work is within budget");
  await screen.findByText(
    "The Owner, an Admin or the Lead can see the amounts. The Owner or an Admin can open them to more roles.",
  );
  expect(container.textContent).not.toContain("$");
  expect(server.asked.join()).not.toContain("overview");
  await user.click(
    screen.getByRole("button", {
      name: "Ask the Owner or an Admin to open them",
    }),
  );
  await screen.findByText("You have asked to see them.");
  await user.click(
    screen.getByRole("button", { name: "Take the question back" }),
  );
  await waitFor(() =>
    expect(server.sent.map((one) => one.method)).toEqual(["PUT", "DELETE"]),
  );
});

it("does not say within budget when the limit is reached", async () => {
  const { server, open } = made();
  server.over = true;
  open(person(["qa"], { access: table() }));
  await screen.findByText("The limit of this month is reached");
  expect(screen.queryByText("Your work is within budget")).toBeNull();
});

it("says what is empty, broken and offline", async () => {
  const empty = made();
  empty.server.data = overview([]);
  empty.open();
  await screen.findByText("No agent has worked in this time.");
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Download table" })
      .disabled,
  ).toBe(true);
  cleanup();
  const broken = made();
  broken.server.broken = true;
  broken.open();
  await screen.findByText("It broke.");
  broken.server.broken = false;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("row", { name: /^Payments/ });
  cleanup();
  made("offline").open();
  await screen.findByRole("row", { name: /^Payments/ });
  await screen.findByText("You see what was loaded last.");
});

it("leaves people out when working alone", async () => {
  history.replaceState(null, "", "/settings/costs?by=person");
  made().open(person(["owner"], { alone: true }));
  await screen.findByRole("radio", { name: "App", checked: true });
  expect(screen.queryByRole("radio", { name: "Person" })).toBeNull();
  await wait();
});

it("never shows an unknown price as nothing", () => {
  const unknown = row("codex", 0, { sum: sum(0, 2), workedOut: true });
  expect(noteOf(unknown, "provider")).toBe("The price is not known");
  expect(noteOf(row("codex", 3, { workedOut: true }), "provider")).toBe(
    "Estimated: Codex reports the use, not the amount",
  );
  expect(noteOf(row("claude", 3), "provider")).toBe("Reported by the provider");
});

it("counts the limit with the careful estimate", () => {
  expect(monthLine(overview([], { month: sum(399, 3) }))).toBe(
    "$2.00 over the limit of $400",
  );
  expect(monthLine(overview([], { limit: undefined }))).toBe("No limit is set");
});

it("starts no formula from the title of a ticket", () => {
  const data = overview([
    row("t", 1, { name: '=HYPERLINK("x")', number: "PAY-1" }),
  ]);
  const { text } = tableFile(data, viewOf("?by=ticket", false), "Everything");
  expect(text).toContain(`"'=HYPERLINK(""x"")","PAY-1"`);
});
