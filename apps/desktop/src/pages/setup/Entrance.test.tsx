// @vitest-environment jsdom
import type { Invitation, SignInWays } from "@asmodeus/contracts";
import { act, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../app/api.ts";
import { start } from "../../app/testserver.ts";
import type { Question } from "../../parts/context.ts";
import { Entrance } from "./Entrance.tsx";

const shell = vi.hoisted(() => ({
  link: undefined as ((page: string) => void) | undefined,
  openSignIn: vi.fn(async () => {}),
  leaveTeamServer: vi.fn(async () => {}),
}));
vi.mock("../../shell/index.ts", () => ({
  openSignIn: shell.openSignIn,
  leaveTeamServer: shell.leaveTeamServer,
  watchLinks: (open: (page: string) => void) => {
    shell.link = open;
    return () => {};
  },
}));

const invitation: Invitation = {
  id: "p7",
  organisation: "Fernhill Labs",
  invitedBy: "Kavya",
  role: "qa",
  at: new Date().toISOString(),
  apps: 3,
};

let ways: SignInWays;
let invitations: Invitation[];
let sent: { method: string; path: string; body: unknown }[];
let finished: unknown;
let no: Record<string, ApiError>;
let asked: Question | undefined;
const enter = vi.fn();

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    if (method !== "GET") sent.push({ method, path, body });
    if (no[path]) throw no[path];
    if (path === "/sign-in" && method === "GET") return ways;
    if (path === "/sign-in") {
      const { way } = body as { way: string };
      return {
        secret: "kept",
        ...(way !== "email" && { page: `https://${way}.example/start` }),
      };
    }
    if (path === "/sign-in/finish") return finished;
    if (path === "/computers") {
      return {
        email: "robin@example.com",
        days: 30,
        computers: [{ id: "c1", current: true }],
      };
    }
    return path === "/invitations" ? invitations : undefined;
  },
} as unknown as Api;

const rest = () => act(() => new Promise((done) => setTimeout(done, 10)));
async function open(gate: "sign_in" | "join") {
  render(
    <Entrance
      api={api}
      gate={gate}
      team="https://team.example.com"
      enter={enter}
      ask={(question) => {
        asked = question;
      }}
    />,
  );
  await rest();
}
const press = (name: string | RegExp) =>
  userEvent.click(screen.getByRole("button", { name }));
const follow = async (page: string) => {
  act(() => shell.link?.(page));
  await rest();
};

beforeEach(() => {
  start();
  ways = { ways: ["github", "email"], days: 30 };
  invitations = [invitation];
  sent = [];
  finished = { email: "robin@example.com", joined: false, session: "s" };
  no = {};
  asked = undefined;
  vi.clearAllMocks();
});

it("sends a link, and signs in with it and the secret together", async () => {
  await open("sign_in");
  screen.getByText("There is no password. Use GitHub or a link by email.");
  screen.getByText(/signed in on this computer for 30 days/);
  await userEvent.type(screen.getByLabelText("Work email"), "robin@{Enter}");
  expect(screen.getByRole("alert").textContent).toMatch(/full email address/);
  expect(sent).toEqual([]);
  await userEvent.type(screen.getByLabelText("Work email"), "example.com");
  await press("Email me a sign-in link");
  expect(sent[0]?.body).toMatchObject({
    way: "email",
    email: "robin@example.com",
  });
  expect(screen.getByRole("status").textContent).toMatch(
    /Open it on this computer. It works once, for 15 minutes./,
  );
  await follow("/tickets/T-1");
  expect(sent).toHaveLength(1);
  await follow("/sign-in?link=abc");
  expect(sent[1]).toEqual({
    method: "POST",
    path: "/sign-in/finish",
    body: { secret: "kept", link: "abc" },
  });
  expect(enter).toHaveBeenCalledOnce();
});

it("offers a new link when one is too old, and takes none it did not ask for", async () => {
  await open("sign_in");
  await follow("/sign-in?link=stolen");
  expect(sent).toEqual([]);
  expect(screen.getByRole("alert").textContent).toMatch(/Ask for a new one/);
  await userEvent.type(
    screen.getByLabelText("Work email"),
    "robin@example.com",
  );
  await press("Email me a sign-in link");
  no["/sign-in/finish"] = new ApiError(
    "link_over",
    "This link does not work any more. Ask for a new one.",
  );
  await follow("/sign-in?link=old");
  expect(screen.getByRole("alert").textContent).toMatch(/Ask for a new one/);
  // The address is still there.
  await press("Email me a sign-in link");
  expect(sent.at(-1)?.path).toBe("/sign-in");
  expect(enter).not.toHaveBeenCalled();
});

it("opens GitHub in the browser", async () => {
  await open("sign_in");
  await press("Continue with GitHub");
  expect(shell.openSignIn).toHaveBeenCalledWith("https://github.example/start");
  screen.getByText(/Go on in your browser/);
  await press("Sign in another way");
  screen.getByRole("button", { name: "Continue with GitHub" });
});

it("leads addresses of the company to its account", async () => {
  ways = {
    ways: ["company", "email"],
    days: 7,
    company: { name: "Okta", domains: ["corp.example"] },
  };
  await open("sign_in");
  expect(screen.queryByRole("button", { name: /GitHub/ })).toBeNull();
  await userEvent.type(screen.getByLabelText("Work email"), "a@corp.example");
  screen.getByText("corp.example signs in with Okta.");
  await press("Continue to Okta");
  expect(sent[0]?.body).toMatchObject({ way: "company" });
  expect(shell.openSignIn).toHaveBeenCalledWith(
    "https://company.example/start",
  );
});

it("says when nobody can sign in, and when the server is away", async () => {
  ways = { ways: [], days: 30 };
  await open("sign_in");
  screen.getByText(/Nobody can sign in to this server yet/);
  no["/sign-in"] = new ApiError("internal", "The team server does not answer.");
  await press("Try again");
  screen.getByText("The team server does not answer.");
});

it("lists an invitation with who, role and apps, and joins", async () => {
  await open("join");
  const list = screen.getByRole("region", { name: "Invitations" });
  expect(within(list).getByRole("listitem").textContent).toMatch(
    /^Fernhill LabsInvited by Kavya as QA · .+ · 3 apps/,
  );
  await press("Join Fernhill Labs");
  expect(sent).toEqual([
    { method: "POST", path: "/invitations/p7", body: { joins: true } },
  ]);
  expect(enter).toHaveBeenCalledOnce();
  // Setup goes on with the one step that is left.
  expect(localStorage.getItem("asmodeus.prefs.p7")).toContain('"joined":true');
});

it("stays when joining is refused", async () => {
  await open("join");
  no["/invitations/p7"] = new ApiError("not_found", "This is gone.");
  await press("Join Fernhill Labs");
  expect(screen.getByRole("alert").textContent).toBe("This is gone.");
  expect(enter).not.toHaveBeenCalled();
  expect(localStorage.getItem("asmodeus.prefs.p7")).not.toContain("joined");
});

it("asks before declining, and then there is only an own organisation", async () => {
  await open("join");
  await press("Decline Fernhill Labs");
  expect(sent).toEqual([]);
  expect(asked?.text).toMatch(/^Kavya is told that you declined/);
  invitations = [];
  await act(async () => asked?.run());
  expect(sent[0]?.body).toEqual({ joins: false });
  screen.getByText(/^No invitations for robin@example.com/);
  expect(screen.queryByRole("button", { name: /Join/ })).toBeNull();
  await press("Create");
  expect(shell.leaveTeamServer).not.toHaveBeenCalled();
  await act(async () => asked?.run());
  expect(shell.leaveTeamServer).toHaveBeenCalledOnce();
});

it("signs out to use another account", async () => {
  await open("join");
  await press("Use a different account");
  await act(async () => asked?.run());
  expect(sent).toEqual([
    { method: "DELETE", path: "/computers/c1", body: undefined },
  ]);
  expect(enter).toHaveBeenCalledOnce();
});

it("tells an address without an invitation how to get one", async () => {
  finished = { email: "robin@example.com", joined: false };
  await open("sign_in");
  await userEvent.type(
    screen.getByLabelText("Work email"),
    "robin@example.com",
  );
  await press("Email me a sign-in link");
  await follow("/sign-in?link=abc");
  screen.getByText(/ask an admin to invite this email/);
  expect(enter).not.toHaveBeenCalled();
  await press("Use a different account");
  expect(enter).toHaveBeenCalledOnce();
  await rest();
  screen.getByRole("heading", { name: "Sign in to Asmodeus" });
});

it("signs an Owner in with a code from the server", async () => {
  ways = { ways: [], days: 30 };
  no["/sign-in/code"] = new ApiError("code_over", "This code does not work.");
  await open("sign_in");
  await press("Use a code from the server");
  const field = screen.getByLabelText("Code from the server");
  expect(document.activeElement).toBe(field);
  await userEvent.type(field, "ABCDE{Enter}");
  await rest();
  expect(screen.getByRole("alert").textContent).toBe(
    "This code does not work.",
  );
  expect(enter).not.toHaveBeenCalled();
  no = {};
  await press("Sign in");
  await rest();
  expect(sent.at(-1)).toMatchObject({
    path: "/sign-in/code",
    body: { code: "ABCDE" },
  });
  expect(enter).toHaveBeenCalledOnce();
});
