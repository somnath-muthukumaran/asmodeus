// @vitest-environment jsdom
import {
  type ActivityEntry,
  type Me,
  type SettingChange,
  type Strategy,
  strategyDefaults,
} from "@asmodeus/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person } from "../../../app/testserver.ts";
import { connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { frame, show } from "../../../parts/harness.tsx";
import { Activity } from "./Activity.tsx";
import {
  amountsHidden,
  dayName,
  details,
  didWhat,
  restoring,
} from "./words.ts";

const owner = person(["owner"]);
const developer = person(["developer"]);

const entry = (
  number: number,
  more: Partial<ActivityEntry>,
): ActivityEntry => ({
  number,
  at: new Date().toISOString(),
  kind: "settings",
  personId: "p2",
  ...more,
});
const set = (
  setting: SettingChange["setting"],
  before: unknown,
  after: unknown,
  part?: string,
): Partial<ActivityEntry> => ({
  change: 0,
  current: false,
  needs: ["settings"],
  setting: { setting, before, after, ...(part && { part }) },
});

const first = (): ActivityEntry[] => [
  entry(9, { ...set("month_limit", 40, 60), appId: "a1" }),
  entry(8, {
    kind: "decisions",
    note: "Good for us",
    decision: {
      kind: "plan_price",
      did: "decide",
      question: "Start the work?",
      item: { kind: "ticket", id: "t1", number: "PAY-3", title: "Export" },
    },
  }),
  entry(7, { ...set("archived", true, false), appId: "a1" }),
];

function made(online = true) {
  const server = {
    sent: [] as { path: string; body?: unknown }[],
    asked: [] as string[],
    entries: first(),
    next: undefined as number | undefined,
    broken: false,
    no: undefined as string | undefined,
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (method !== "GET") {
        server.sent.push({ path, body });
        if (server.no) throw new ApiError("wrong_step", server.no);
        return undefined;
      }
      server.asked.push(path);
      if (path === "/apps")
        return [{ id: "a1", name: "Payments", archived: false }];
      if (path === "/people")
        return [
          { id: "p2", name: "Ann Lee", roles: ["lead"], status: "active" },
        ];
      if (server.broken) throw new ApiError("internal", "It broke.");
      if (path.includes("before="))
        return { entries: [entry(2, set("app_name", "Old", "New"))] };
      return {
        entries: path.includes("kind=agents") ? [] : server.entries,
        ...(server.next !== undefined && { next: server.next }),
      };
    },
  } as unknown as Api;
  const session: Session = {
    api,
    connection: online
      ? { state: "online" }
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
          <Activity />
        </SessionContext>,
        me,
      ),
  };
}
const row = (name: RegExp) => screen.findByRole("button", { name });

beforeEach(() => history.replaceState(null, "", "/settings/activity"));
afterEach(cleanup);

it("lists who did what by day, with the app and the time", async () => {
  made().open();
  await row(/Ann Lee raised the limit of a month Payments \d\d:\d\d$/);
  await row(/approved the plan and the price of PAY-3 Export Organisation/);
  screen.getByRole("region", { name: /^Today, \d+ \w+$/ });
});

it("goes by time, with each day once", async () => {
  const { server, open } = made();
  server.entries = [
    entry(9, { ...set("app_key", "A", "B"), at: "2026-03-02T10:00:00Z" }),
    entry(8, { ...set("app_key", "B", "C"), at: "2026-03-04T10:00:00Z" }),
    entry(7, { ...set("app_key", "C", "D"), at: "2026-03-02T09:00:00Z" }),
  ];
  open();
  await screen.findAllByRole("region", { name: /Mar/ });
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((one) => one.textContent),
  ).toEqual([
    expect.stringContaining("4 Mar"),
    expect.stringContaining("2 Mar"),
  ]);
});

it("opens a line with before, after, note and link", async () => {
  made().open();
  const user = userEvent.setup();
  await user.click(await row(/raised the limit/));
  await waitFor(() => screen.getByText("$60"));
  expect(screen.getAllByRole("term").map((one) => one.textContent)).toEqual([
    "Before",
    "After",
  ]);
  await user.click(await row(/approved the plan/));
  screen.getByText("“Good for us”");
  screen.getByText("A decision stays, because work was built on it.");
  await user.click(screen.getByRole("button", { name: "Open PAY-3" }));
  expect(frame.address).toBe("/tickets/PAY-3");
});

it("restores a setting, and says why when that is not possible", async () => {
  const { server, open } = made();
  const user = userEvent.setup();
  open();
  await user.click(await row(/raised the limit/));
  await user.click(screen.getByRole("button", { name: "Restore" }));
  expect(server.sent).toEqual([
    { path: "/activity/9/restore", body: { change: 0 } },
  ]);
  await screen.findAllByText(/The old setting holds again/);
  server.no = "It is already set like this.";
  await user.click(screen.getByRole("button", { name: "Restore" }));
  await screen.findByText("It is already set like this.");
});

it("asks before going back stops work", async () => {
  const { server, open } = made();
  const user = userEvent.setup();
  open();
  await user.click(await row(/brought the app back/));
  await user.click(screen.getByRole("button", { name: "Restore" }));
  const question = await screen.findByRole("alertdialog");
  expect(server.sent).toHaveLength(0);
  await user.click(
    within(question).getByRole("button", { name: "Archive Payments" }),
  );
  await waitFor(() => expect(server.sent).toHaveLength(1));
});

it("lets others read, and names who can restore", async () => {
  made().open(developer);
  const user = userEvent.setup();
  await user.click(await row(/raised the limit/));
  screen.getByText("The Owner or an Admin can restore it.");
  expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
});

it("filters by kind, app and person, and clears", async () => {
  const { server, open } = made();
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByRole("radio", { name: "Decisions" }));
  await user.click(screen.getByRole("button", { name: "App: All apps" }));
  await user.click(await screen.findByRole("button", { name: "Payments" }));
  await user.click(screen.getByRole("button", { name: "Person: Everyone" }));
  await user.click(await screen.findByRole("button", { name: "Ann Lee" }));
  await waitFor(() =>
    expect(server.asked).toContain(
      "/activity?kind=decisions&appId=a1&personId=p2",
    ),
  );
  expect(frame.address).toBe(
    "/settings/activity?kind=decisions&app=a1&person=p2",
  );
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(frame.address).toBe("/settings/activity");
});

it("says when nothing matches", async () => {
  history.replaceState(null, "", "/settings/activity?kind=agents");
  made().open();
  await userEvent.click(
    await screen.findByRole("button", { name: "Clear search and filters" }),
  );
  await row(/raised the limit/);
});

it("shows older ones on asking", async () => {
  const { server, open } = made();
  server.next = 7;
  open();
  await userEvent.click(
    await screen.findByRole("button", { name: "Show older" }),
  );
  await row(/changed the name of the app/);
  await row(/raised the limit/);
  expect(server.asked).toContain("/activity?before=7");
  expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
});

it("is empty, broken and offline", async () => {
  const empty = made();
  empty.server.entries = [];
  empty.open();
  await screen.findByText("Nothing was changed or decided yet");
  cleanup();
  const broken = made();
  broken.server.broken = true;
  broken.open();
  await screen.findByText("It broke.");
  cleanup();
  made(false).open();
  await userEvent.click(await row(/raised the limit/));
  screen.getByText("You see what was loaded last.");
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Restore" }).disabled,
  ).toBe(true);
});

it("leaves people out when working alone", async () => {
  made().open(person(["owner"], { alone: true }));
  await row(/raised the limit/);
  expect(screen.queryByRole("radio", { name: "People" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Person/ })).toBeNull();
});

it("has words for every setting", () => {
  const { mvp } = strategyDefaults.strategies as Record<string, Strategy>;
  if (!mvp) throw new Error("no strategy");
  const rows: [Partial<ActivityEntry>, string, string | undefined][] = [
    [set("month_limit", undefined, 5), "set a limit for a month", "No limit"],
    [set("month_limit", 5, undefined), "took the limit of a month away", "$5"],
    [
      { ...set("app_strategy", "mvp", "x"), names: { mvp: "MVP" } },
      "moved the app to another strategy",
      "MVP",
    ],
    [
      set("access", "off", "view", "costs/qa"),
      "changed what QA may do: Costs in money",
      "Off",
    ],
    [
      set(
        "decision_rule",
        { roles: ["lead", "qa"], rule: "one is enough" },
        { roles: ["qa"], rule: "one is enough" },
        "what",
      ),
      "changed who decides: What",
      "Lead, QA: one is enough",
    ],
    [
      set("providers", [], ["codex"], "providersOff"),
      "changed which providers are allowed",
      "All are allowed",
    ],
    [
      set("providers", 0.8, 0.6, "warnAt"),
      "changed when people are warned about a plan",
      "80%",
    ],
    [
      set("tool_rules", "registry", "any", "internet"),
      "changed what agents can reach on the internet",
      "Only to install parts of software",
    ],
    [
      set("tool_rules", [], ["rm"], "never"),
      "changed the commands that never run",
      "Nothing",
    ],
    [
      set("models", undefined, { provider: "codex", model: "gpt-6" }, "strong"),
      "changed the model for strong work",
      "The app chooses",
    ],
    [
      { ...set("agent", "medium", "low", "effort"), agent: "Builder" },
      "changed the effort of the Builder",
      "Medium",
    ],
    [
      { ...set("agent", [], ["write-migration"], "skills"), agent: "Tester" },
      "changed the skills of the Tester",
      "None",
    ],
    [
      { ...set("agent", false, true, "off"), agent: "My builder" },
      "turned the My builder off",
      undefined,
    ],
    [
      { ...set("agent", false, true, "added"), agent: "My builder" },
      "added the agent My builder",
      undefined,
    ],
    [
      { ...set("skill", false, true, "deleted"), skill: "Emails" },
      "deleted the skill Emails",
      undefined,
    ],
    [
      { ...set("skill", "Be short", "Be long", "text"), skill: "Emails" },
      "changed the text of the skill Emails",
      "Be short",
    ],
    [
      {
        ...set("skill", false, true, "flaky-or-bug"),
        skill: "Flaky or a bug?",
      },
      "turned the skill Flaky or a bug? off",
      undefined,
    ],
    [
      {
        ...set("agent", ["s1", "gone"], [], "skills"),
        agent: "Tester",
        names: { s1: "Emails" },
      },
      "changed the skills of the Tester",
      "Emails, A skill that was deleted",
    ],
    [
      { ...set("agent", "", "Be kind", "instructions"), agent: "Tester" },
      "changed the instructions of the Tester",
      "The built-in ones",
    ],
    [set("strategy", undefined, mvp, "x"), "added the strategy MVP", undefined],
    [
      set("strategy", mvp, { ...mvp, ticketBudgetUSD: 99 }, "mvp"),
      "changed the strategy MVP",
      "$99, before $20",
    ],
  ];
  for (const [part, sentence, value] of rows) {
    const one = entry(1, part);
    expect(didWhat(one)).toBe(sentence);
    expect(details(one)[0]?.[1]).toBe(value);
  }
});

it("does not read hidden amounts as no limit", () => {
  const hidden = entry(1, set("month_limit", undefined, undefined));
  expect(amountsHidden(hidden)).toBe(true);
  expect(details(hidden)).toEqual([]);
  expect(didWhat(hidden)).toBe("changed the limit of a month");
});

it("needs the right to see money for a limit", () => {
  const limit = entry(1, {
    ...set("month_limit", 4, 5),
    needs: ["settings", "costs"],
  });
  const access = structuredClone(owner.access);
  access.costs = { ...access.costs, admin: "off" };
  expect(restoring(limit, person(["admin"], { access })).can).toBe(false);
  expect(restoring(limit, person(["admin"])).can).toBe(true);
});

it("names the days", () => {
  const now = new Date(2026, 11, 22, 12);
  expect(dayName(new Date(2026, 11, 21, 23), now)).toBe("Yesterday, 21 Dec");
  expect(dayName(new Date(2026, 11, 18), now)).toBe("Friday, 18 Dec");
  expect(dayName(new Date(2025, 11, 18), now)).toBe("Thursday, 18 Dec 2025");
});

it("names the person whose role, status, apps or time away changed", () => {
  const about = {
    about: { id: "p7", name: "Kim Ode", roles: [], status: "active" },
  } as unknown as Partial<ActivityEntry>;
  const says = (...of: Parameters<typeof set>) => {
    const one = entry(1, { ...set(...of), ...about });
    return [didWhat(one), details(one)[0]?.[1]];
  };
  expect(says("person_role", ["qa"], ["lead"])).toEqual([
    "changed the role of Kim Ode",
    "QA",
  ]);
  expect(says("person_status", "active", "deactivated")[0]).toBe(
    "deactivated Kim Ode",
  );
  expect(says("person_status", "deactivated", "active")[0]).toBe(
    "reactivated Kim Ode",
  );
  expect(says("person_status", "invited", "deactivated")[0]).toBe(
    "took back the invitation of Kim Ode",
  );
  expect(says("person_status", "deactivated", "invited")[0]).toBe(
    "invited Kim Ode again",
  );
  expect(says("person_status", "invited", "active")[0]).toBe(
    "joined the organisation",
  );
  expect(says("person_apps", ["a1"], ["a2"])[0]).toBe(
    "changed the apps of Kim Ode",
  );
  const away = {
    personId: "p8",
    backOn: "2027-01-04",
    at: "2027-01-01T00:00:00Z",
  };
  expect(says("stand_in", undefined, away)).toEqual([
    "named a stand-in for Kim Ode",
    "Nobody",
  ]);
  expect(says("stand_in", away, undefined)).toEqual([
    "ended the time away of Kim Ode",
    "Until Mon 4 Jan",
  ]);
});

it("has words for the settings of the organisation", () => {
  const says = (
    setting: SettingChange["setting"],
    before: unknown,
    after: unknown,
  ) => {
    const one = entry(1, {
      ...set(setting, before, after),
      names: { p7: "Kim Ode" },
    });
    return [didWhat(one), details(one)[0]?.[1]];
  };
  expect(says("work_days", ["monday", "friday"], ["monday"])).toEqual([
    "changed the working week",
    "Monday, Friday",
  ]);
  expect(says("signed_in_days", 30, 7)[1]).toBe("30 days");
  expect(
    says("docs_place", { address: "git@host.test:docs.git" }, undefined),
  ).toEqual([
    "changed where the documents of all apps are kept",
    "git@host.test:docs.git",
  ]);
  expect(says("storage", "local", "team_server")).toEqual([
    "moved the organisation to a team server",
    undefined,
  ]);
  expect(says("organisation_owner", undefined, "p7")[0]).toBe(
    "asked Kim Ode to become the Owner",
  );
  const code = entry(
    1,
    set("sign_in_code", undefined, {
      computer: "This computer",
      madeAt: "2026-12-30T10:00:00Z",
    }),
  );
  expect(didWhat(code)).toBe(
    "signed in with a code that was made on the server",
  );
  expect(details(code).flat().join(" ")).toContain(
    "This computer, with a code made on",
  );
});
