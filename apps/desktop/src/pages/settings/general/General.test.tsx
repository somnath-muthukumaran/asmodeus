// @vitest-environment jsdom
import type { Me, Move, General as Settings } from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person } from "../../../app/testserver.ts";
import { connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { SessionContext } from "../../../lib/session.ts";
import {
  dollars,
  showMoneyIn,
  toCents,
} from "../../../parts/decision/money.ts";
import { frame, run, show, wait } from "../../../parts/harness.tsx";
import { General } from "./General.tsx";
import { rateText, zones, zoneText } from "./words.ts";

const shell = vi.hoisted(() => ({
  saveFile: vi.fn(async () => true),
  joinTeamServer: vi.fn(async () => {}),
  leaveTeamServer: vi.fn(async () => {}),
  openSignIn: vi.fn(async () => {}),
}));
vi.mock("../../../shell/index.ts", () => shell);

const settings: Settings = {
  revision: 3,
  name: "Acme Works",
  shortName: "AW",
  ownerIds: ["p1"],
  timeZone: "Asia/Kolkata",
  workDays: ["monday", "tuesday"],
  currency: "USD",
  signedInDays: 30,
  logTime: "90 days",
  storage: "local",
  ways: { ways: ["email", "github"], days: 30 },
  repositories: [
    { id: "r1", name: "shop", app: "Shop", host: "GitHub" },
    { id: "r2", name: "till", app: "Till" },
  ],
};

let now: Settings;
let move: Move;
let sent: { method: string; path: string; body?: unknown }[];
let no: ApiError | undefined;
/** What the server says after a request that changes something. */
let after: Partial<Record<string, () => void>>;
let broken = false;

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    if (method === "GET") {
      if (broken) throw new ApiError("internal", "It broke.");
      if (path === "/people")
        return [
          { id: "p1", name: "Robin Vale", roles: ["owner"], status: "active" },
          { id: "lin", name: "Lin Moor", roles: ["lead"], status: "active" },
          { id: "lee", name: "Lee Fox", roles: ["qa"], status: "invited" },
        ];
      return path === "/move" ? { ...move } : { ...now };
    }
    sent.push({ method, path, body });
    if (no) throw no;
    after[`${method} ${path}`]?.();
    if (path === "/organisation" && method === "PATCH") {
      const { revision, docsInApps, ...change } = body as Settings & {
        docsInApps?: boolean;
      };
      now = { ...now, ...change, revision: revision + 1 };
      if (docsInApps) delete now.docsRepository;
    }
    if (path === "/move/sign-in") return {};
    return { ...move };
  },
  blob: async (path: string) => {
    sent.push({ method: "GET", path });
    return new Blob(["zip"]);
  },
} as unknown as Api;

const user = userEvent.setup();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => user.click(button(name));
const pick = (name: string) => user.click(screen.getByRole("radio", { name }));
const sure = (name: string) =>
  user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name }),
  );

async function start(me: Me = person(["owner"]), away = false) {
  const view = show(
    <SessionContext
      value={{
        api,
        connection: away
          ? connectionOf({ online: false, server: false, alone: false })
          : { state: "online" },
        outbox: new Outbox(api, "p1", () => {}),
        listen: () => () => {},
        last: new Map(),
      }}
    >
      <General />
    </SessionContext>,
    me,
  );
  await wait();
  return view;
}

beforeEach(() => {
  now = structuredClone(settings);
  move = { step: "none", back: false };
  sent = [];
  no = undefined;
  after = {};
  broken = false;
  vi.clearAllMocks();
  history.replaceState(null, "", "/settings/general");
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  showMoneyIn(undefined);
});

it("changes one setting at a time and takes it back", async () => {
  await start();
  await pick("INR ₹");
  await wait();
  expect(sent).toEqual([
    {
      method: "PATCH",
      path: "/organisation",
      body: { currency: "INR", revision: 3 },
    },
  ]);
  await press("Undo");
  await wait();
  // It goes on from what stands there now.
  expect(sent.at(-1)?.body).toEqual({ currency: "USD", revision: 4 });

  await user.click(screen.getByRole("checkbox", { name: "Friday" }));
  await wait();
  expect(sent.at(-1)?.body).toMatchObject({
    workDays: ["monday", "tuesday", "friday"],
  });
  await pick("1 year");
  await wait();
  expect(sent.at(-1)?.body).toMatchObject({ logTime: "1 year" });
});

it("needs a name, and shows why something was refused", async () => {
  await start();
  const name = screen.getByLabelText("Name");
  expect(screen.queryByRole("button", { name: "Save the name" })).toBeNull();
  await user.clear(name);
  await press("Save the name");
  expect(screen.getByText("A name is needed")).toBeTruthy();
  expect(sent).toEqual([]);
  await user.type(name, "Fernhill");
  no = new ApiError("conflict", "Somebody else changed these settings first.");
  await press("Save the name");
  await wait();
  expect(sent.at(-1)?.body).toMatchObject({ name: "Fernhill" });
  expect(screen.getByRole("alert").textContent).toContain("Somebody else");
});

it("offers the organisation to an active person, who has to accept", async () => {
  await start();
  await press("Transfer ownership");
  await press(/^New Owner/);
  // An invited person cannot get it.
  expect(screen.queryByText("Lee Fox")).toBeNull();
  await user.click(screen.getByText("Lin Moor"));
  after["POST /organisation/offer"] = () => {
    now.offer = { personId: "lin", byId: "p1", at: "2026-01-05T09:00:00Z" };
  };
  await press("Ask them");
  await wait();
  expect(sent.at(-1)).toEqual({
    method: "POST",
    path: "/organisation/offer",
    body: { personId: "lin" },
  });
  expect(screen.getByText(/^Waiting for Lin Moor to accept/)).toBeTruthy();
  after["DELETE /organisation/offer"] = () => {
    delete now.offer;
  };
  await press("Take it back");
  await wait();
  expect(button("Transfer ownership")).toBeTruthy();
});

it("shows the hosts of the code and connects nothing", async () => {
  await start();
  expect(screen.getByText("Shop · GitHub")).toBeTruthy();
  expect(screen.getByText("Till · A folder on a computer")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /connect/i })).toBeNull();
});

it("keeps docs in one repository only with an address", async () => {
  await start();
  await pick("A private docs repository");
  await press("Save");
  expect(screen.getByText(/are needed/)).toBeTruthy();
  await user.type(screen.getByLabelText("Address"), "git@host.test:a/docs.git");
  await press("Save");
  await wait();
  expect(sent.at(-1)?.body).toMatchObject({
    docsRepository: { address: "git@host.test:a/docs.git", mainBranch: "main" },
  });
  await pick("In each app's repository");
  await wait();
  expect(sent.at(-1)?.body).toMatchObject({ docsInApps: true });
});

it("saves an export, and says nothing about shared usage", async () => {
  await start();
  expect(screen.queryByText(/anonymous/i)).toBeNull();
  await press("Export");
  await wait();
  expect(sent.at(-1)?.path).toBe("/organisation/export");
  expect(shell.saveFile).toHaveBeenCalledWith(
    expect.stringMatching(/^AW-export-.*\.zip$/),
    expect.any(Blob),
  );
});

it("deletes only after the name was typed", async () => {
  await start();
  await press("Delete organisation");
  const last = () => button("Delete for good") as HTMLButtonElement;
  await user.type(screen.getByLabelText(/^Type Acme/), "acme works");
  expect(last().disabled).toBe(true);
  await user.clear(screen.getByLabelText(/^Type Acme/));
  await user.type(screen.getByLabelText(/^Type Acme/), "Acme Works");
  expect(last().disabled).toBe(false);
  no = new ApiError("wrong_step", "Agents are working.");
  await user.click(last());
  await wait();
  expect(sent.at(-1)).toEqual({
    method: "DELETE",
    path: "/organisation",
    body: { name: "Acme Works" },
  });
  expect(screen.getByText("Agents are working.")).toBeTruthy();
});

it("moves to a team server step by step", async () => {
  await start();
  await pick("A team server");
  expect(screen.getByText("What is not moved")).toBeTruthy();
  await press("Begin the move");
  expect(screen.getByText("All three are needed.")).toBeTruthy();
  await user.type(
    screen.getByLabelText("Address of the team server"),
    "https://team.test",
  );
  await user.type(screen.getByLabelText("Set-up code"), "ABCDE-FGHIJ");
  no = new ApiError("code_over", "This code does not work.");
  await press("Begin the move");
  await wait();
  expect(screen.getByText("This code does not work.")).toBeTruthy();
  no = undefined;
  const at =
    (step: Move["step"], more: Partial<Move> = {}) =>
    () => {
      move = {
        step,
        back: false,
        address: "https://team.test",
        email: "robin@example.test",
        ways: { ways: ["email"], days: 30 },
        ...more,
      };
    };
  after["POST /move"] = at("copying");
  await press("Begin the move");
  await wait();
  expect(sent.at(-1)?.body).toEqual({
    address: "https://team.test",
    code: "ABCDE-FGHIJ",
    email: "robin@example.test",
  });
  expect(screen.getByRole("status").textContent).toBe("Copying and comparing");
  // Without the proof there is no way to switch.
  at("sign_in")();
  await wait(1100);
  expect(screen.queryByRole("button", { name: "Switch over" })).toBeNull();
  await press("Use a link by email");
  await wait();
  expect(screen.getByText(/^A link is on its way/)).toBeTruthy();
  after["POST /move/sign-in/finish"] = at("ready");
  await run(() => frame.go("/settings/general?link=abc.def"));
  await wait();
  expect(sent.at(-1)).toMatchObject({
    path: "/move/sign-in/finish",
    body: { link: "abc.def" },
  });
  expect(location.search).toBe("");
  after["POST /move/finish"] = at("moved", {
    oldData: { folder: "/data/server", names: ["asmodeus.db", "files"] },
  });
  await press("Switch over");
  await wait();
  expect(screen.getByText("Everything is at team.test now")).toBeTruthy();
  expect(screen.getByText("/data/server")).toBeTruthy();
  expect(screen.getByText(/^Sign-ins of the coding tools/)).toBeTruthy();
  await press("Go to the team server");
  expect(shell.joinTeamServer).toHaveBeenCalledWith("https://team.test");
  await press("Delete the old copy");
  await sure("Delete the old copy");
  await wait();
  expect(sent.at(-1)).toMatchObject({
    method: "DELETE",
    path: "/move/old-data",
  });
});

it("breaks a move off and says why one failed", async () => {
  move = { step: "copying", back: false, address: "https://team.test" };
  await start();
  after["DELETE /move"] = () => {
    move = { step: "none", back: false, problem: "Nothing was moved." };
  };
  await press("Break it off");
  await wait();
  expect(sent.at(-1)).toMatchObject({ method: "DELETE", path: "/move" });
  expect(screen.getByText("Nothing was moved.")).toBeTruthy();
});

it("asks before the team server is left", async () => {
  now.storage = "team_server";
  move = { step: "none", back: false, address: "https://team.test" };
  await start();
  expect(screen.getByText("team.test")).toBeTruthy();
  expect(screen.getByText("Stay signed in")).toBeTruthy();
  await pick("Local only");
  expect(sent).toEqual([]);
  after["POST /move/back"] = () => {
    move = { step: "moved", back: true, address: "https://team.test" };
  };
  await sure("Move it here");
  await wait();
  expect(sent.at(-1)?.path).toBe("/move/back");
  await press("Go on on this computer");
  expect(shell.leaveTeamServer).toHaveBeenCalled();
});

it("is only read without the right, away from the Owner, and after a move", async () => {
  await start(person(["product"]));
  expect(screen.queryByRole("button", { name: /Export|Delete/ })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Transfer ownership" }),
  ).toBeNull();
  expect(screen.getByText("Only the Owner can change this.")).toBeTruthy();
  await pick("INR ₹");
  await pick("A team server");
  await user.click(screen.getByRole("checkbox", { name: "Friday" }));
  expect(sent).toEqual([]);
  cleanup();
  const me = person(["owner"]);
  if (me.organisation) me.organisation.movedTo = "https://team.test";
  await start(me);
  await pick("INR ₹");
  expect(sent).toEqual([]);
  expect(
    screen.queryByRole("button", { name: "Delete organisation" }),
  ).toBeNull();
});

it("hides owners and sign-in when working alone", async () => {
  await start(person(["owner"], { alone: true }));
  expect(screen.queryByText("Owner")).toBeNull();
  expect(screen.queryByText("Stay signed in")).toBeNull();
  expect(button("Delete organisation")).toBeTruthy();
});

it("says that it does not load, and tries again", async () => {
  broken = true;
  await start();
  expect(screen.getByText("It broke.")).toBeTruthy();
  broken = false;
  await press("Try again");
  await wait();
  expect(screen.getByLabelText("Name")).toBeTruthy();
});

it("shows amounts in the chosen currency and never without its sign", () => {
  expect([dollars(5), toCents(1234.5)]).toEqual(["$5", "$1,234.50"]);
  showMoneyIn({ currency: "EUR", perDollar: 0.5, day: "2026-01-02" });
  expect([dollars(5), toCents(1234.5), toCents(0.001)]).toEqual([
    "€2.50",
    "€617.25",
    "under €0.01",
  ]);
  expect(
    rateText({
      ...settings,
      money: { currency: "EUR", perDollar: 0.9, day: "2026-01-02" },
    }),
  ).toBe("$1 is €0.90 by the rate of 2 January.");
});

it("lists places with their distance, also one it does not know", () => {
  expect(zoneText("Asia/Kolkata")).toBe("Asia/Kolkata · UTC+05:30");
  const all = zones("Mars/Base").map((one) => one.value);
  expect(all).toContain("Mars/Base");
  expect(all).not.toContain("Asia/Calcutta");
  expect(new Set(all).size).toBe(all.length);
});
