// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Frame } from "./Frame.tsx";
import { person, secret, server, start, table } from "./testserver.ts";

// These tests are about the frame: Home stands empty, with its name as title.
vi.mock("./content.tsx", async (original) => {
  const { content } = await original<typeof import("./content.tsx")>();
  const { "/": _, ...others } = content;
  return { content: others };
});

vi.mock("../shell/index.ts", () => ({
  inApp: () => false,
  watchLinks: () => () => {},
}));

const organisation = { id: "o1", name: "Acme Works", shortName: "Acme" };
const apps = [
  { id: "a1", name: "Shop Front", key: "SHF", strategy: "production" },
  { id: "a2", name: "Sandbox", key: "BOX", strategy: "mvp" },
  { id: "a3", name: "Old One", key: "OLD", strategy: "mvp" },
].map((a) => ({ ...a, archived: a.id === "a3" }));

function ready(at = "/", me = person(["owner"])) {
  start(at);
  server.me = { ...me, organisation };
  server.answers["/apps"] = apps;
  server.counts = { decisions: 2, agents: 0, decisionsByApp: { a2: 2 } };
}
const open = () =>
  render(<Frame url="http://127.0.0.1:5000" secret={secret} />);
const title = (name: string) =>
  screen.findByRole("heading", { level: 1, name });
const switcher = () => screen.findByRole("button", { name: /Switch app/ });
const pick = async (name: RegExp) => {
  await userEvent.click(await switcher());
  await userEvent.click(screen.getByRole("menuitemradio", { name }));
};
/** The key is listened for a moment after the page is drawn. */
const settled = () => act(() => new Promise((done) => setTimeout(done, 20)));
const newButton = () => screen.getByRole("button", { name: "New" });
const at = () => location.pathname + location.search;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the app switcher", () => {
  it("lists the apps, all of them together, and what can be done", async () => {
    ready();
    open();
    const button = await switcher();
    expect(button.textContent).toContain("Acme");
    expect(button.textContent).toContain("All apps");
    expect(screen.queryByRole("img", { name: "Asmodeus" })).toBeNull();
    await userEvent.click(button);
    const menu = screen.getByRole("menu");
    within(menu).getByText("Your apps in Acme Works");
    within(menu).getByText("Your organisations");
    const items = [...menu.querySelectorAll('[role^="menuitem"]')].map(
      (item) => item.textContent,
    );
    expect(items).toHaveLength(7);
    expect(items[0]).toContain("Shop Front Production · every step is checked");
    expect(items[1]).toContain("Sandbox MVP · fewer steps, faster");
    expect(items[1]).toContain("2 waiting for you");
    expect(items[2]).toContain("Inbox, Tickets and Running together");
    expect(items[3]).toContain("Name, code, strategy, people");
    expect(items[4]).toContain("Manage apps");
    expect(items[5]).toContain("Acme Works");
    expect(items[6]).toContain("Join or create another");
    expect(menu.textContent).not.toContain("Old One");
    const all = within(menu).getByRole("menuitemradio", { name: /All apps/ });
    expect(all.getAttribute("aria-checked")).toBe("true");
  });

  it("changes the app, keeps the page and remembers it", async () => {
    ready("/tickets?q=pay");
    open();
    await title("Tickets");
    await pick(/Shop Front/);
    const button = await switcher();
    expect(button.textContent).toContain("Acme Works · Production");
    expect(button.textContent).toContain("Shop Front");
    expect(at()).toBe("/tickets?q=pay");
    screen.getByText("Switched to Shop Front.");
    await pick(/All apps/);
    expect((await switcher()).textContent).toContain("All apps");
  });

  it.each([
    ["/tickets/SHF-1", "/tickets", "Tickets"],
    ["/ideas/IDEA-7", "/ideas", "Ideas"],
    ["/releases/SHF-R1", "/tickets", "Tickets"],
  ])("leaves %s for its list", async (from, to, name) => {
    ready(from);
    open();
    await switcher();
    await pick(/Sandbox/);
    await title(name);
    expect(at()).toBe(to);
  });

  it("keeps an item with all apps together", async () => {
    ready("/tickets/SHF-1");
    open();
    await switcher();
    await pick(/Shop Front/);
    await title("Tickets");
    history.pushState(null, "", "/tickets/SHF-1");
    act(() => void dispatchEvent(new PopStateEvent("popstate")));
    await title("SHF-1");
    await pick(/All apps/);
    expect(at()).toBe("/tickets/SHF-1");
  });

  it("shows all apps when the chosen one is gone", async () => {
    ready();
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a3" }));
    open();
    expect((await switcher()).textContent).toContain("All apps");
  });

  it("leads to the pages for apps and organisations", async () => {
    for (const [name, path] of [
      [/New app/, "/new-app"],
      [/Manage apps/, "/settings/apps"],
      [/Join or create/, "/setup"],
    ] as const) {
      ready();
      open();
      await userEvent.click(await switcher());
      await userEvent.click(screen.getByRole("menuitem", { name }));
      expect(at()).toBe(path);
    }
  });

  it("offers no page that the role may not see", async () => {
    const access = table();
    access.apps = {};
    access.settings = {};
    ready("/", person(["developer"], { access }));
    open();
    await userEvent.click(await switcher());
    expect(screen.queryByRole("menuitem", { name: /^New app/ })).toBeNull();
    screen.getByRole("menuitem", { name: "Ask for a new app" });
    expect(screen.queryByRole("menuitem", { name: /Manage apps/ })).toBeNull();
    screen.getByRole("menuitem", { name: /Join or create/ });
  });

  it("says nothing of a team to a person who works alone", async () => {
    ready("/", person(["owner"], { alone: true }));
    open();
    await userEvent.click(await switcher());
    const menu = screen.getByRole("menu");
    within(menu).getByText("Your apps");
    expect(menu.textContent).not.toMatch(/people|team|Owner/);
  });

  it("works with the keyboard", async () => {
    ready();
    open();
    (await switcher()).focus();
    await userEvent.keyboard("{Enter}");
    screen.getByRole("menu");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect((await switcher()).textContent).toContain("Sandbox");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("leaves the logo where there is no organisation or no app", async () => {
    for (const set of [
      () => {
        server.me = person(["owner"], { organisation: false });
      },
      () => {
        server.answers["/apps"] = [];
      },
    ]) {
      ready();
      set();
      // Home would lead to Setup without an organisation.
      history.replaceState(null, "", "/inbox");
      open();
      await title("Inbox");
      screen.getByRole("img", { name: "Asmodeus" });
      expect(screen.queryByRole("button", { name: /Switch app/ })).toBeNull();
    }
  });
});

describe("New", () => {
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", {
      key: "n",
      bubbles: true,
      cancelable: true,
      ...init,
    });
    act(() => void document.activeElement?.dispatchEvent(event));
    return event;
  };

  it("opens Home with an empty box", async () => {
    ready("/inbox");
    open();
    await title("Inbox");
    await settled();
    expect(newButton().textContent).toContain("Ctrl N");
    await userEvent.click(newButton());
    await title("Home");
    expect(at()).toBe("/?new");
  });

  it.each([
    ["Linux x86_64", { ctrlKey: true }, { metaKey: true }, "Control+N"],
    ["MacIntel", { metaKey: true }, { ctrlKey: true }, "Meta+N"],
  ])("has its key on %s", async (platform, keys, wrong, shortcut) => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    ready("/inbox");
    open();
    await title("Inbox");
    await settled();
    expect(newButton().getAttribute("aria-keyshortcuts")).toBe(shortcut);
    press(wrong);
    press({ ...keys, shiftKey: true });
    expect(press({ ...keys, repeat: true }).defaultPrevented).toBe(true);
    expect(at()).toBe("/inbox");
    expect(press(keys).defaultPrevented).toBe(true);
    expect(at()).toBe("/?new");
  });

  it("works from a field and with a narrow sidebar", async () => {
    ready("/inbox");
    open();
    await title("Inbox");
    await settled();
    await userEvent.click(
      screen.getByRole("button", { name: "Collapse the sidebar" }),
    );
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    press({ ctrlKey: true });
    expect(at()).toBe("/?new");
    field.remove();
  });

  it("waits while a menu is open", async () => {
    ready("/inbox");
    open();
    await title("Inbox");
    await settled();
    await userEvent.click(await switcher());
    press({ ctrlKey: true });
    expect(at()).toBe("/inbox");
  });

  it("does nothing in a full window", async () => {
    ready("/setup");
    open();
    await title("Set up your organisation");
    await settled();
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(false);
    expect(at()).toBe("/setup");
  });
});
