// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { accessDefaults, type Role } from "@asmodeus/contracts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Frame } from "./Frame.tsx";
import {
  happened,
  person,
  Socket,
  secret,
  server,
  start,
  table,
} from "./testserver.ts";

// These tests are about the frame: Home stands empty, with its name as title.
vi.mock("./content.tsx", async (original) => {
  const { content } = await original<typeof import("./content.tsx")>();
  const { "/": _, ...others } = content;
  return { content: others };
});

// The links that the desktop app hands on.
const links = vi.hoisted(() => ({
  open: undefined as ((page: string) => void) | undefined,
}));
vi.mock("../shell/index.ts", () => ({
  inApp: () => false,
  leaveTeamServer: async () => {},
  watchLinks: (open: (page: string) => void) => {
    links.open = open;
    return () => {};
  },
}));

const open = () =>
  render(<Frame url="http://127.0.0.1:5000" secret={secret} />);
const title = (name: string) =>
  screen.findByRole("heading", { level: 1, name });
const menu = () => screen.getByRole("navigation", { name: "Main menu" });
const entries = () =>
  within(menu())
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"));
const link = (path: string) =>
  within(menu())
    .getAllByRole("link")
    .find((a) => a.getAttribute("href") === path) as HTMLElement;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const content = () => document.getElementById("content") as HTMLElement;
/** Lets promises and the history of jsdom come to rest. */
const wait = (ms = 20) =>
  act(() => new Promise<void>((done) => setTimeout(done, ms)));
/** A link from outside the menu, as a page would hold it. */
async function follow(to: string) {
  const a = document.createElement("a");
  a.href = to;
  document.body.append(a);
  await userEvent.click(a);
  a.remove();
}

const everyPage = [
  "/",
  "/inbox",
  "/ideas",
  "/tickets",
  "/knowledge",
  "/designs",
  "/running",
  "/arsenal",
];
/** What a frame asks for after a break. */
const everything = [
  "/apps",
  "/apps",
  "/counts",
  "/inbox",
  "/me",
  "/strategies",
  "/usage",
];
const settings = () => screen.queryByRole("button", { name: "Settings" });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the menu", () => {
  it.each(accessDefaults.roles)(
    "shows %s what the table allows",
    async (role) => {
      start();
      server.me = person([role as Role]);
      open();
      await title("Home");
      expect(entries()).toEqual(everyPage);
      expect(!!settings()).toBe(role === "owner" || role === "admin");
    },
  );

  it("leaves out what is off, and Arsenal only when all of its parts are", async () => {
    start();
    const access = table();
    for (const key of ["ideas", "designs", "models", "skills", "instr"]) {
      access[key] = { developer: "off" };
    }
    server.me = person(["developer"], { access });
    open();
    await title("Home");
    expect(entries()).toEqual(
      everyPage.filter((p) => p !== "/ideas" && p !== "/designs"),
    );
  });

  it("follows a change of the table, and leaves a page that is gone", async () => {
    start("/knowledge");
    server.me = person(["developer"]);
    open();
    await title("Knowledge");
    const access = table();
    access.knowledge = { developer: "off" };
    server.me = person(["developer"], { access });
    server.asked = [];
    await happened("organisation");
    await title("Home");
    expect(entries()).not.toContain("/knowledge");
    expect(
      screen.getAllByText(
        "Your role does not see Knowledge. The Owner or an Admin can change that.",
      ).length,
    ).toBeGreaterThan(0);
    // The sidebar was drawn anew, so it asked for its own parts again.
    const own = server.asked.filter((p) => p === "/me" || p === "/counts");
    expect(own).toEqual(["/me"]);
  });

  it("shows the parts of a page while the person is there, and may see them", async () => {
    start("/skills");
    open();
    await title("Skill library");
    expect(entries()).toEqual([...everyPage, "/skills"]);
    expect(link("/skills").getAttribute("aria-current")).toBe("page");
    expect(link("/arsenal").getAttribute("aria-current")).toBeNull();
    const access = table();
    access.skills = { developer: "off" };
    server.me = person(["developer"], { access });
    await happened("organisation");
    await title("Home");
    expect(entries()).not.toContain("/skills");
  });

  it("shows counts, and no number for none", async () => {
    start();
    open();
    await title("Home");
    expect(link("/inbox").textContent).toBe("Inbox");
    server.counts = { decisions: 3, agents: 2, decisionsByApp: {} };
    server.asked = [];
    for (const object of ["decision", "job", "stage_run", "ticket"]) {
      act(() =>
        Socket.all.at(-1)?.onmessage?.({ data: JSON.stringify({ object }) }),
      );
    }
    await waitFor(() =>
      expect(link("/inbox").textContent).toContain("3 waiting for you"),
    );
    await waitFor(() =>
      expect(server.asked.sort()).toEqual(["/counts", "/inbox", "/usage"]),
    );
    expect(link("/running").textContent).toContain("2 running");
  });

  it("names the roles of a person, but not when they work alone", async () => {
    start();
    server.me = person(["developer", "qa"]);
    open();
    await title("Home");
    expect(button(/Robin Vale/).textContent).toContain("Developer, QA");
    server.me = person(["developer"], { alone: true });
    await happened("person");
    expect(button(/Robin Vale/).textContent).not.toContain("Developer");
    expect(settings()).not.toBeNull();
  });
});

describe("a page that may not be seen", () => {
  const text = (page: string) =>
    `Your role does not see ${page}. The Owner, an Admin or the Lead can change that.`;
  const developer = () => {
    const access = table();
    access.people = { admin: "edit", lead: "edit" };
    access.designs = { developer: "off" };
    server.me = person(["developer"], { access });
  };

  it("is not opened by a link, and says who can change it", async () => {
    start("/inbox");
    developer();
    open();
    await title("Inbox");
    await follow("/designs");
    expect(screen.getAllByText(text("Designs")).length).toBeGreaterThan(0);
    expect(location.pathname).toBe("/inbox");
    await follow("/settings/general");
    expect(screen.getAllByText(text("General")).length).toBeGreaterThan(0);
    expect(location.pathname).toBe("/inbox");
  });

  it("leads home from the address, and the message goes after 5 seconds", async () => {
    start("/designs/workspace");
    server.answers["/designs"] = { items: [], screens: [] };
    developer();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await title("Home");
    expect(location.pathname).toBe("/");
    const shown = () => screen.queryAllByText(text("Design workspace")).length;
    // The message comes right after the page.
    await screen.findAllByText(text("Design workspace"));
    await act(() => vi.advanceTimersByTimeAsync(5500));
    expect(shown()).toBe(0);
  });
});

describe("a message at the bottom", () => {
  it("gets its own room, and leaves none behind", async () => {
    let measure = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(changed: () => void) {
          measure = changed;
        }
        observe() {}
        disconnect() {}
      },
    );
    const room = () =>
      document.documentElement.style.getPropertyValue("--message-room");
    let height = 58;
    const size = vi
      .spyOn(HTMLOListElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => ({ height }) as DOMRect);
    start("/inbox");
    const access = table();
    access.designs = { developer: "off" };
    server.me = person(["developer"], { access });
    open();
    await title("Inbox");
    await follow("/designs");
    act(() => measure());
    expect(room()).toBe("58px");
    await userEvent.click(button("Dismiss"));
    height = 0;
    act(() => measure());
    expect(room()).toBe("");
    size.mockRestore();
    vi.unstubAllGlobals();
    // jsdom lays nothing out: the page ends above the room by this rule.
    expect(
      readFileSync(join(import.meta.dirname, "Frame.module.css"), "utf8"),
    ).toContain("height: calc(100vh - var(--message-room, 0px));");
  });
});

describe("addresses", () => {
  it.each([
    ["/", "Home"],
    ["/help", "Help"],
    ["/setup", "Set up your organisation"],
    ["/new-app", "Name your app"],
    ["/designs/workspace", "Design workspace"],
    ["/tickets/PAY-1", "PAY-1"],
    ["/ideas/IDEA-7", "IDEA-7"],
    ["/releases/PAY-R4", "PAY-R4"],
    ["/settings/strategies", "Strategies"],
    ["/settings/computers", "Computers"],
    ["/settings", "Strategies"],
    ["/nothing/here", "Home"],
    ["/releases", "Home"],
  ])("%s opens %s", async (path, name) => {
    start(path);
    server.answers["/designs"] = { items: [], screens: [] };
    open();
    await title(name);
  });

  it("opens a link to the app, if the role may see the page", async () => {
    start();
    const access = table();
    access.designs = { developer: "off" };
    server.me = person(["developer"], { access });
    links.open = undefined;
    open();
    // The app listens a moment after the person is known.
    await vi.waitFor(() => expect(links.open).toBeDefined());
    await title("Home");
    act(() => links.open?.("/tickets/PAY-1?tab=files"));
    await title("PAY-1");
    expect(location.search).toBe("?tab=files");
    act(() => links.open?.("/designs"));
    expect(screen.getAllByText(/does not see Designs/).length).toBeGreaterThan(
      0,
    );
    expect(location.pathname).toBe("/tickets/PAY-1");
  });

  it("uses the full window without the sidebar", async () => {
    for (const path of ["/setup", "/new-app", "/designs/workspace"]) {
      start(path);
      server.answers["/designs"] = { items: [], screens: [] };
      open();
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByRole("navigation")).toBeNull();
    }
    expect(screen.queryByRole("img", { name: "Asmodeus" })).toBeNull();
  });

  it("shows the logo in Setup", async () => {
    start("/setup");
    open();
    await title("Set up your organisation");
    screen.getByRole("img", { name: "Asmodeus" });
  });

  it("keeps Settings to those who may see it, but not the parts about you", async () => {
    start("/settings");
    server.me = person(["developer"]);
    open();
    await title("Your providers");
    const side = screen.getByRole("navigation", { name: "Settings" });
    expect(
      within(side)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "Costs",
      "Activity",
      "Your providers",
      "Appearance",
      "Notifications",
      "Computers",
    ]);
  });

  it("opens the settings of the person from their menu", async () => {
    start();
    server.me = person(["developer"]);
    open();
    await title("Home");
    await userEvent.click(button(/Robin Vale/));
    await userEvent.click(
      screen.getByRole("menuitem", { name: /Your settings/ }),
    );
    await title("Your providers");
  });

  it("marks the entry of the menu, also for a release", async () => {
    start("/releases/PAY-R4");
    open();
    await title("PAY-R4");
    expect(link("/tickets").getAttribute("aria-current")).toBe("page");
  });
});

describe("Back", () => {
  const back = () => screen.queryByRole("button", { name: /^Back to/ });

  it("is hidden at first, then names the page and restores it", async () => {
    start("/tickets?mine=1&q=pay");
    open();
    await title("Tickets");
    expect(back()).toBeNull();
    content().scrollTop = 240;
    await userEvent.click(link("/inbox"));
    await title("Inbox");
    expect(content().scrollTop).toBe(0);
    await userEvent.click(button("Back to Tickets"));
    await wait();
    await title("Tickets");
    expect(location.pathname + location.search).toBe("/tickets?mine=1&q=pay");
    expect(content().scrollTop).toBe(240);
  });

  it("leaves Settings, not the part before", async () => {
    start("/tickets/PAY-1");
    open();
    await title("PAY-1");
    content().scrollTop = 90;
    await userEvent.click(button("Settings"));
    await title("Strategies");
    await userEvent.click(screen.getByRole("link", { name: "General" }));
    await title("General");
    await userEvent.click(button("Back to PAY-1"));
    await wait();
    await title("PAY-1");
    expect(content().scrollTop).toBe(90);
  });

  it("is what Esc does in a full window", async () => {
    start("/inbox");
    open();
    await title("Inbox");
    await follow("/new-app");
    await title("Name your app");
    await userEvent.keyboard("{Escape}");
    await wait();
    await title("Inbox");
    await userEvent.keyboard("{Escape}");
    await wait();
    expect(location.pathname).toBe("/inbox");
  });

  it("goes home from a full window that was opened first", async () => {
    start("/setup");
    open();
    await title("Set up your organisation");
    await userEvent.click(button("Back"));
    await title("Home");
  });
});

describe("Setup", () => {
  it("comes first without an organisation, and where it was left", async () => {
    start();
    server.me = person(["owner"], { organisation: false });
    open();
    await title("Set up your organisation");

    start();
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ setup: 1 }));
    open();
    await title("Connect the AI you already pay for");
    await userEvent.click(button("Skip to the app"));
    await title("Home");
  });

  it("leaves a page alone that a link opened", async () => {
    start("/inbox");
    server.me = person(["owner"], { organisation: false });
    open();
    await title("Inbox");
  });
});

describe("what a person chooses", () => {
  it("remembers the theme and the narrow sidebar for each person", async () => {
    start();
    const first = open();
    await title("Home");
    await userEvent.click(button("Switch to dark theme"));
    await userEvent.click(button("Collapse the sidebar"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    button("Expand the sidebar");
    first.unmount();

    const second = open();
    await title("Home");
    button("Expand the sidebar");
    button("Switch to light theme");
    second.unmount();

    server.me = person(["owner"], { id: "p2" });
    open();
    await title("Home");
    button("Collapse the sidebar");
    button("Switch to dark theme");
    expect(document.documentElement.dataset.theme).toBe("system");
  });
});

describe("the connection", () => {
  it("sends the session and keeps the secret out of everything kept", async () => {
    start("/tickets");
    open();
    await title("Tickets");
    expect(Socket.all).toHaveLength(1);
    expect(Socket.all[0]?.url).toBe("ws://127.0.0.1:5000/live");
    expect(Socket.all[0]?.protocols).toEqual(["asmodeus", `bearer.${secret}`]);
    expect(server.headers[0]).toEqual({ Authorization: `Bearer ${secret}` });
    await userEvent.click(button("Collapse the sidebar"));
    const kept = JSON.stringify([
      { ...localStorage },
      { ...sessionStorage },
      history.state,
      location.href,
    ]);
    expect(kept).not.toContain(secret);
    expect(document.body.innerHTML).not.toContain(secret);
  });

  it("says when the server does not answer, tries again and asks everything", async () => {
    start();
    server.down = true;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await screen.findByText(/Next try in 1 second\./);
    screen.getByText("The server does not answer.");
    screen.getByText("Loading…");
    let before = 1;
    for (const seconds of [2, 4, 8, 16, 30, 30]) {
      await act(() => vi.advanceTimersByTimeAsync(before * 1000));
      await screen.findByText(new RegExp(`Next try in ${seconds} seconds`));
      before = seconds;
    }
    server.down = false;
    server.asked = [];
    await userEvent.click(button("Try again"));
    await title("Home");
    expect(screen.queryByText("The server does not answer.")).toBeNull();
    expect(server.asked.sort()).toEqual(everything);
  });

  it("keeps the page while the server is away", async () => {
    start("/inbox");
    open();
    await title("Inbox");
    server.asked = [];
    act(() => Socket.all[0]?.close());
    await screen.findByText(/Next try in 1 second\./);
    await title("Inbox");
    await wait(1100);
    expect(screen.queryByText("The server does not answer.")).toBeNull();
    // The page asks for its own parts too.
    expect(server.asked).toEqual(expect.arrayContaining(everything));
  });

  const network = (on: boolean) => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(on);
    act(() => void window.dispatchEvent(new Event(on ? "online" : "offline")));
  };

  it("tells the team server from this computer, and says when all is well again", async () => {
    start();
    open();
    await title("Home");
    network(false);
    screen.getByText("This computer is offline.");
    screen.getByText(/Approving and team settings have to wait\./);
    network(true);
    await screen.findByText("Connected again.");
    expect(screen.queryByText("This computer is offline.")).toBeNull();
    act(() => Socket.all.at(-1)?.close());
    await screen.findByText("The team server does not answer.");
    screen.getByText(/your own agents go on/);
  });

  it("does not speak of a team to a person who works alone", async () => {
    start();
    server.me = person(["owner"], { alone: true });
    open();
    await title("Home");
    network(false);
    screen.getByText(/You can read, write and decide\./);
    // Their server is on this computer, so there is nothing to try again.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    network(true);
  });

  it("sends what waited from before, and says so", async () => {
    start();
    localStorage.setItem(
      "asmodeus.outbox.p1",
      JSON.stringify([
        { id: "a", method: "POST", path: "/ideas", body: {}, what: "The idea" },
      ]),
    );
    open();
    await screen.findByText("The idea is sent now.");
    expect(server.asked).toContain("/ideas");
    expect(localStorage.getItem("asmodeus.outbox.p1")).toBeNull();
  });
});

describe("the keyboard", () => {
  it("goes from the skip link through the menu, and to the title of a new page", async () => {
    const user = userEvent.setup();
    start();
    open();
    await title("Home");
    const stops: string[] = [];
    for (let at = 0; at < 17; at++) {
      await user.tab();
      const on = document.activeElement as HTMLElement;
      const words = ["New", "Jump to", "Usage"].find((w) =>
        on.textContent?.startsWith(w),
      );
      stops.push(
        on.getAttribute("aria-label") ??
          on.getAttribute("href") ??
          words ??
          "person",
      );
    }
    expect(stops).toEqual([
      "#content",
      "Collapse the sidebar",
      "New",
      "Jump to",
      ...everyPage,
      "Usage",
      "person",
      "Help",
      "Settings",
      "Switch to dark theme",
    ]);

    screen.getByRole("link", { name: "Skip to content" }).focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(content());
    expect(location.hash).toBe("");

    link("/inbox").focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(await title("Inbox"));
  });
});

describe("on a team server", () => {
  const team = "https://team.example.com";
  const openTeam = () =>
    render(<Frame url="http://127.0.0.1:5000" secret={secret} team={team} />);

  it("asks to sign in, and opens the app after that", async () => {
    start();
    server.gate = { status: 401, code: "not_signed_in" };
    server.answers["/sign-in"] = { ways: ["email"], days: 30 };
    openTeam();
    await title("Sign in to Asmodeus");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByText(/Next try in/)).toBeNull();
  });

  it("shows nothing of the person any more when the session ends", async () => {
    start();
    openTeam();
    await screen.findByRole("button", { name: /Robin Vale/ });
    server.gate = { status: 401, code: "not_signed_in" };
    server.answers["/sign-in"] = { ways: ["email"], days: 30 };
    act(() => Socket.all.at(-1)?.close());
    await title("Sign in to Asmodeus");
    expect(screen.queryByText(/Robin Vale/)).toBeNull();
  });

  it("offers the invitations to a person who has not joined", async () => {
    start();
    server.gate = { status: 403, code: "not_allowed" };
    server.answers["/computers"] = { email: "a@b.c", days: 30, computers: [] };
    server.answers["/invitations"] = [
      { id: "p1", organisation: "Acme Works", role: "qa", apps: 1 },
    ];
    openTeam();
    await title("Choose an organisation");
    server.gate = undefined;
    await userEvent.click(button("Join Acme Works"));
    // Setup opens, with the one step that is left.
    await title("Connect the AI you already pay for");
    button("Later. I only read and decide");
  });

  it("leads back from a server that does not answer", async () => {
    start();
    server.down = true;
    openTeam();
    await screen.findByText("team.example.com does not answer");
    await userEvent.click(button("Leave this server"));
    await screen.findByRole("alertdialog");
  });
});

it("says where the organisation went, and takes the sign-in of a move to General", async () => {
  start("/tickets");
  if (server.me.organisation) {
    server.me.organisation.movedTo = "https://team.example.com";
  }
  open();
  expect(
    await screen.findByText("What is on this computer can only be read"),
  ).toBeTruthy();
  expect(
    screen.getByText("The organisation is at team.example.com."),
  ).toBeTruthy();
  await act(async () => links.open?.("/sign-in?link=abc.def"));
  await title("General");
  expect(
    screen.queryByText("What is on this computer can only be read"),
  ).toBeNull();
});
