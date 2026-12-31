// @vitest-environment jsdom
import type {
  DesignChat,
  Designs,
  Drawing,
  InboxCard,
  Me,
  Message,
  Screen,
  ScreenComment,
  ScreenDetail,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { show, wait } from "../../../parts/harness.tsx";
import { card, made } from "../../tickets/testing.ts";
import { shownAt } from "./places.ts";
import { Workspace } from "./Workspace.tsx";

const design = person(["design"]);
const developer = person(["developer"]);
const time = {
  createdAt: "2026-03-09T10:00:00Z",
  updatedAt: "2026-03-09T10:00:00Z",
};
const file = (name: string) => ({
  file: `beds/form/${name}.html`,
  fingerprint: name,
  address: `/shown/${name}`,
});
const drawn = (part: Partial<Screen> = {}): Screen => ({
  id: "s1",
  revision: 1,
  ...time,
  appId: "a1",
  repositoryId: "r1",
  folder: "beds/form",
  flow: "Beds",
  name: "Bed form",
  version: 1,
  state: "in_review",
  fingerprint: "x",
  files: { main: file("default"), empty: file("empty") },
  ...part,
});
const said = (
  id: string,
  part: Partial<ScreenComment> = {},
): ScreenComment => ({
  id,
  revision: 1,
  ...time,
  screenId: "s1",
  fileState: "main",
  x: 640,
  y: 400,
  version: 1,
  personId: "p2",
  text: "Too small",
  replies: [],
  ...part,
});
const asks = (waits = ["p1"]): InboxCard => {
  const one = card("c1", "i7", waits);
  return {
    ...one,
    item: { kind: "idea", id: "i7", title: "Beds" },
    decision: {
      ...one.decision,
      kind: "look",
      itemKind: "idea",
      mayDecide: ["design"],
      versions: [{ documentId: "s1", version: 1, fingerprint: "x" }],
    },
  };
};

let world: ReturnType<typeof made>;
let detail: ScreenDetail;
let broken: boolean;
let chat: DesignChat;
let rows: Designs["items"][number]["screens"];

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  world = made();
  broken = false;
  chat = { messages: [], drawings: [] };
  const one = drawn();
  detail = {
    screen: one,
    versions: [one],
    comments: [],
    together: ["s1"],
    mayAskChange: false,
    ideaId: "i7",
  };
  rows = [
    { rowId: "S1", name: "Bed form", state: "in_review", screenId: "s1" },
    { rowId: "S2", name: "Bed list", state: "no_file" },
  ];
  const { api } = world.session;
  const read = api.request;
  Object.assign(api, {
    at: (path: string) => `http://127.0.0.1${path}`,
    request: async (path: string, init?: { method?: string }) => {
      if (!init?.method || init.method === "GET") {
        if (path.startsWith("/screens/")) {
          if (broken) throw new Error("no");
          return detail;
        }
        if (path.endsWith("/design-chat")) return chat;
        if (path === "/designs")
          return {
            items: [
              {
                itemKind: "idea",
                itemId: "i7",
                number: "IDEA-7",
                title: "Beds",
                appId: "a1",
                ownerId: "p2",
                drawing: false,
                screens: rows,
              },
            ],
            screens: [detail.screen],
          } satisfies Designs;
        if (/^\/(documents|decisions)\?/.test(path)) return [];
      } else if (/^\/(commands|messages)\//.test(path)) {
        world.server.sent.push({
          method: "POST",
          path,
          body: (init as { body: Record<string, unknown> }).body,
        });
        return { effect: "done" };
      }
      return read(path, init as never);
    },
  });
});

async function open(who: Me = design, query = "idea=IDEA-7") {
  start(`/designs/workspace?${query}`);
  show(
    <SessionContext value={world.session}>
      <Workspace />
    </SessionContext>,
    who,
  );
  for (let i = 0; i < 4; i++) await wait();
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const none = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).toBeNull();
const text = () => document.body.textContent ?? "";
const sent = () =>
  world.server.sent.map(({ path, body: { commandId: _, ...body } }) => [
    path,
    body,
  ]);

describe("the design workspace", () => {
  it("shows a screen with its states, and one without a file", async () => {
    await open();
    expect(text()).toContain("2 screens · 0 signed · IDEA-7");
    expect(
      screen.getByTitle("Picture of Bed form").getAttribute("src"),
    ).toContain("/shown/default");
    expect(screen.getByRole("radio", { name: "When empty" })).toBeTruthy();
    // Who may draw can ask for a state that is missing.
    expect(screen.getByRole("radio", { name: "While loading" })).toBeTruthy();
    await userEvent.click(button(/Bed list/));
    await wait();
    expect(text()).toContain("Bed list has no file yet");
  });

  it("finds the screens of an idea that is split, with its tickets", () => {
    const item = (n: number, screens: typeof rows) => ({
      itemKind: "ticket" as const,
      itemId: `t${n}`,
      number: `GA-${n}`,
      title: "",
      appId: "a1",
      ownerId: "p2",
      ideaId: "i7",
      drawing: false,
      screens,
    });
    const found = shownAt(
      { items: [item(1, rows), item(2, rows.slice(0, 1))], screens: [drawn()] },
      new URLSearchParams("idea=IDEA-7&of=i7"),
    );
    expect(found?.places.map((one) => one.name)).toEqual([
      "Bed form",
      "Bed list",
    ]);
  });

  it("says when screens are not there, not drawn, or did not come", async () => {
    await open(design, "ticket=GA-99");
    expect(text()).toContain("These screens are not there");
    cleanup();
    rows = [];
    await open();
    expect(text()).toContain("No screens yet");
    cleanup();
    rows = [
      { rowId: "S1", name: "Bed form", state: "in_review", screenId: "s1" },
    ];
    broken = true;
    world.session.last.delete("/screens/s1");
    await open();
    expect(button("Try again")).toBeTruthy();
  });

  it("offers the decision only to who may take it", async () => {
    detail.look = asks().decision;
    world.server.cards = [asks()];
    await open();
    await userEvent.click(button("Decide"));
    await wait();
    expect(button("Yes, like this")).toBeTruthy();
    cleanup();
    world.server.cards = [asks(["p2"])];
    await open(developer);
    none("Decide");
    expect(text()).toContain("Changing them needs another role");
  });

  it("does not offer a yes to who drew the screen by hand", async () => {
    detail.screen = { ...detail.screen, authorId: "p1" };
    detail.look = asks([]).decision;
    world.server.cards = [asks([])];
    await open();
    const decide = screen.queryByRole("button", { name: "Decide" });
    if (decide) {
      await userEvent.click(decide);
      await wait();
    }
    none("Yes, like this");
  });

  it("asks for a change of a signed screen with a note", async () => {
    detail = {
      ...detail,
      screen: drawn({
        state: "signed",
        signature: { personId: "p2", role: "design", at: time.createdAt },
      }),
      mayAskChange: true,
    };
    await open();
    expect(text()).toContain("Signed by Kim Sand. It is locked");
    await userEvent.click(button("Request changes"));
    const dialog = within(screen.getByRole("dialog"));
    const send = dialog.getByRole("button", { name: "Request changes" });
    expect(send).toHaveProperty("disabled", true);
    await userEvent.type(dialog.getByRole("textbox"), "Bigger button");
    await userEvent.click(send);
    await wait();
    expect(sent()).toEqual([
      [
        "/commands/request-screen-change",
        { screenId: "s1", version: 1, note: "Bigger button" },
      ],
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("compares an earlier version with the newest", async () => {
    const one = drawn({ version: 2 });
    const before = drawn({
      state: "signed",
      files: { main: file("before") },
      signature: { personId: "p2", role: "design", at: time.createdAt },
    });
    detail = { ...detail, screen: one, versions: [one, before] };
    await open();
    await userEvent.click(button("History"));
    await userEvent.click(button("Compare version 1 with now"));
    await wait();
    const at = (name: string) => screen.getByTitle(name).getAttribute("src");
    expect(at("Version 1 of Bed form")).toContain("/shown/before");
    expect(at("Version 2 of Bed form")).toContain("/shown/default");
    none("Comment");
    await userEvent.click(button("Back to the newest"));
    expect(screen.getByTitle("Picture of Bed form")).toBeTruthy();
  });
});

describe("comments on a screen", () => {
  it("pins one to a place, also with the keyboard", async () => {
    await open(developer);
    await userEvent.click(button("Comment"));
    button(/^Place of the new comment/).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}");
    await userEvent.type(
      screen.getByRole("textbox", { name: /New comment/ }),
      "Move it",
    );
    await userEvent.click(button("Post"));
    await wait();
    expect(sent()).toEqual([
      [
        "/commands/comment-on-screen",
        { screenId: "s1", fileState: "main", x: 660, y: 220, text: "Move it" },
      ],
    ]);
  });

  it("answers, hands on, resolves and gives to the Designer", async () => {
    detail.comments = [said("k1")];
    await open();
    expect(button("Comment 1 by Kim Sand")).toBeTruthy();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Reply" }),
      "Yes{Enter}",
    );
    await userEvent.click(button("Hand over"));
    await userEvent.click(
      await screen.findByRole("button", { name: "Kim Sand" }),
    );
    await userEvent.click(button("Ask the agent to fix"));
    await userEvent.click(button("Resolve"));
    await wait();
    expect(sent().map(([, body]) => body)).toEqual([
      { commentId: "k1", answer: "Yes" },
      { commentId: "k1", forId: "p2" },
      { commentId: "k1", forAgent: true },
      { commentId: "k1", resolved: true },
    ]);
    // Of somebody else.
    none("More for comment 1");
  });

  it("changes and deletes only one's own", async () => {
    detail.comments = [said("k1", { personId: "p1" })];
    await open(developer);
    none("Ask the agent to fix");
    await userEvent.click(button("More for comment 1"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Change" }));
    const field = screen.getByRole("textbox", { name: "Change your comment" });
    await userEvent.clear(field);
    await userEvent.type(field, "Much too small");
    await userEvent.click(button("Save"));
    await wait();
    await userEvent.click(button("More for comment 1"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(button("Delete"));
    await wait();
    expect(sent().map(([, body]) => body)).toEqual([
      { commentId: "k1", text: "Much too small" },
      { commentId: "k1", delete: true },
    ]);
  });

  it("hides handing over from who works alone", async () => {
    detail.comments = [said("k1", { personId: "p1" })];
    await open(person(["owner"], { alone: true }));
    none("Hand over");
    expect(button("Ask the agent to fix")).toBeTruthy();
  });
});

describe("the talk with the Designer", () => {
  const message = (id: string, part: Partial<Message>): Message => ({
    id,
    revision: 1,
    ...time,
    chatId: "c9",
    text: "Make it calmer",
    ...part,
  });
  const drawing = (id: string, part: Partial<Drawing> = {}): Drawing => ({
    id,
    revision: 1,
    ...time,
    appId: "a1",
    ideaId: "i7",
    files: [
      {
        repositoryId: "r1",
        screenId: "s1",
        name: "Bed form",
        fileState: "empty",
        file: "beds/form/empty.html",
        after: "empty",
        state: "written",
      },
    ],
    ...part,
  });
  const talk = () =>
    within(
      screen.getByRole("complementary", { name: "Talk with the Designer" }),
    );
  const write = () => screen.getByRole("textbox", { name: /Message the/ });

  it("sends a message, stops the work on it, and tries again", async () => {
    await open();
    await userEvent.type(write(), "Draw the form{Enter}");
    expect(sent()).toEqual([
      ["/commands/ask-designer", { ideaId: "i7", text: "Draw the form" }],
    ]);
    expect((write() as HTMLTextAreaElement).value).toBe("");
    cleanup();
    chat.messages = [message("m1", { personId: "p1", step: "drawing" })];
    await open();
    expect(talk().getByText("Working on the screens")).toBeTruthy();
    await userEvent.click(button("Stop"));
    expect(sent().at(-1)?.[0]).toBe("/messages/m1/stop");
    cleanup();
    chat.messages = [message("m1", { personId: "p1", step: "stopped" })];
    await open();
    expect(text()).toContain("Stopped. No screen was changed.");
    await userEvent.click(button("Try again"));
    expect(sent().at(-1)?.[0]).toBe("/messages/m1/again");
    cleanup();
    chat.messages = [
      message("m1", { step: "failed", personId: "p1", noAnswerBecause: "No." }),
    ];
    await open();
    expect(talk().getByRole("alert").textContent).toBe("No.");
  });

  it("shows what was drawn, jumps to it, and undoes it in one step", async () => {
    chat.messages = [
      message("m1", { personId: "p2", step: "done" }),
      message("m2", {
        createdAt: "2026-03-09T10:01:00Z",
        text: "It is **calmer** now.",
        drawingId: "d1",
      }),
    ];
    chat.drawings = [drawing("d1", { messageId: "m1" })];
    await open();
    expect(talk().getByText("calmer").tagName).toBe("STRONG");
    await userEvent.click(button("Bed form: When empty"));
    expect(location.search).toContain("state=empty");
    await userEvent.click(button("Undo"));
    expect(sent()).toEqual([["/commands/undo-drawing", { drawingId: "d1" }]]);
    cleanup();
    chat.drawings = [
      drawing("d1", { undoneById: "p1" }),
      drawing("d2", { undoes: "d1", createdAt: "2026-03-09T10:02:00Z" }),
    ];
    await open();
    none("Undo");
    expect(text()).toContain("Taken back by you");
    expect(text()).toContain("Undone. Bed form: as before.");
  });

  it("asks for a missing state, and for the repair of a broken file", async () => {
    await open(design, "idea=IDEA-7&state=error");
    await userEvent.click(button("Ask the agent to draw it"));
    expect(sent()[0]).toEqual([
      "/commands/ask-designer",
      {
        ideaId: "i7",
        text: "Draw how it looks: when it fails.",
        pointsAt: [{ screenId: "s1", fileState: "error" }],
      },
    ]);
    cleanup();
    chat.messages = [
      message("m1", {
        personId: "p2",
        step: "waiting",
        pointsAt: [{ screenId: "s1", fileState: "error" }],
      }),
    ];
    await open(design, "idea=IDEA-7&state=error");
    none("Ask the agent to draw it");
    expect(text()).toContain("The Designer is working on it");
    cleanup();
    chat.messages = [];
    detail.screen.files = {
      main: { ...file("default"), broken: "It shows nothing." },
    };
    await open();
    expect(screen.queryByTitle("Picture of Bed form")).toBeNull();
    none("Edit");
    await userEvent.click(button("Ask the agent to fix it"));
    expect(sent().at(-1)?.[1]).toMatchObject({
      pointsAt: [{ screenId: "s1", fileState: "main" }],
    });
  });

  it("only shows the talk to people who may not draw", async () => {
    chat.messages = [message("m1", { personId: "p2", step: "drawing" })];
    chat.drawings = [drawing("d1", { personId: "p2" })];
    await open(developer, "idea=IDEA-7&state=error");
    expect(text()).toContain("changed a text on Bed form.");
    expect(text()).toContain("Editors ask the Designer for changes.");
    expect(screen.queryByRole("textbox", { name: /Message the/ })).toBeNull();
    none("Undo");
    none("Stop");
    none("Ask the agent to draw it");
    none("Edit");
    await userEvent.click(button("Hide chat"));
    expect(text()).not.toContain("Editors ask");
    await userEvent.click(button("Show chat"));
    expect(text()).toContain("Editors ask");
  });

  describe("with its texts", () => {
    const box = { x: 100, y: 80, width: 200, height: 40 } as DOMRect;
    const inFrame = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      "contentDocument",
    ) as PropertyDescriptor;
    beforeEach(() => {
      Object.defineProperty(HTMLIFrameElement.prototype, "contentDocument", {
        configurable: true,
        get() {
          const page: Document | null = inFrame.get?.call(this);
          const own = page?.defaultView as typeof globalThis | null | undefined;
          if (own) own.Range.prototype.getBoundingClientRect = () => box;
          return page;
        },
      });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      Object.defineProperty(
        HTMLIFrameElement.prototype,
        "contentDocument",
        inFrame,
      );
    });

    const edit = async (name = "Edit") => {
      vi.stubGlobal(
        "fetch",
        async () => new Response("<h1>New bed</h1><p>Length</p>"),
      );
      await userEvent.click(button(name));
      await wait();
    };

    it("points at a part, and changes a text in its place", async () => {
      await open();
      await edit();
      await userEvent.click(button("New bed"));
      await userEvent.click(button("Ask the Designer about it"));
      expect(document.activeElement).toBe(write());
      expect(talk().getByText("“New bed” · Bed form")).toBeTruthy();
      await userEvent.type(write(), "Shorter{Enter}");
      expect(sent()[0]?.[1]).toEqual({
        ideaId: "i7",
        text: "Shorter",
        pointsAt: [{ screenId: "s1", fileState: "main", text: "New bed" }],
      });
      expect(text()).not.toContain("Pointing at");
      await userEvent.dblClick(button("Length"));
      const field = screen.getByRole("textbox", { name: "Edit text: Length" });
      await userEvent.clear(field);
      await userEvent.type(field, "Width{Enter}");
      expect(sent()[1]).toEqual([
        "/commands/change-screen-text",
        {
          screenId: "s1",
          fileState: "main",
          fingerprint: "default",
          before: "Length",
          nth: 0,
          after: "Width",
        },
      ]);
    });

    it("asks before a signed screen gets its next version", async () => {
      detail.screen.state = "signed";
      await open();
      await edit();
      await userEvent.dblClick(button("Length"));
      await userEvent.keyboard("x{Enter}");
      expect(sent()).toEqual([]);
      await userEvent.click(button("Start the next version"));
      expect(sent()[0]?.[0]).toBe("/commands/change-screen-text");
    });

    it("marks what is new, also for those who only look", async () => {
      detail.changed = [{ fileState: "main", text: "Length", nth: 0 }];
      await open(developer);
      await edit("What changed");
      expect(button("Length, Changed")).toHaveProperty("disabled", true);
    });
  });
});
