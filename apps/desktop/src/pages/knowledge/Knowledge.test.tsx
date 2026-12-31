// @vitest-environment jsdom
import type {
  KnowledgeTree,
  Me,
  PageComment,
  PageLine,
  PageView,
} from "@asmodeus/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { type Api, ApiError } from "../../app/api.ts";
import { person } from "../../app/testserver.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { frame, show } from "../../parts/harness.tsx";
import { Knowledge } from "./Knowledge.tsx";
import { above, foldersIn, toNodes } from "./words.ts";

const owner = person(["owner"]);
const page = (id: string, part: Partial<PageLine> = {}): PageLine => ({
  id,
  kind: "written",
  title: id,
  folder: "product",
  state: "current",
  ownerId: "p2",
  changedById: "p2",
  changedAt: "2026-12-01T10:00:00Z",
  ...part,
});
const tree = (): KnowledgeTree => ({
  folders: [
    { id: "shared", name: "Acme · shared", shared: true, holds: true },
    { id: "product", name: "Product", about: "What it is for", holds: true },
    { id: "engineering", name: "Engineering", holds: true },
    { id: "ideas", name: "Ideas", holds: false },
    { id: "idea:i1", name: "Refunds · IDEA-7", parent: "ideas", holds: false },
    {
      id: "f1",
      name: "Runbooks",
      parent: "engineering",
      revision: 4,
      holds: true,
    },
  ],
  pages: [
    page("Glossary"),
    page("Payouts", { state: "in_review", ownerId: "p1", folder: "f1" }),
    page("Old rules", { state: "out_of_date" }),
    page("Brief", { kind: "document", folder: "idea:i1", ideaId: "i1" }),
  ],
  gaps: [
    {
      id: "g1",
      revision: 2,
      title: "Refund reasons",
      folder: "product",
      count: 6,
      agents: ["builder", "tester"],
      lastAt: "2026-12-01T10:00:00Z",
      writing: false,
    },
  ],
});

function made(online = true) {
  const server = {
    tree: tree(),
    text: "## Codes\n\nR1 is **late**. <img src=x onerror=alert(1)>",
    comments: [
      {
        id: "k1",
        personId: "p2",
        text: "Is <b>R2</b> gone?",
        createdAt: "2026-12-01T10:00:00Z",
      } as PageComment,
    ],
    reviewDate: undefined as string | undefined,
    sent: [] as { path: string; method: string; body: unknown }[],
    no: undefined as string | undefined,
  };
  const viewOf = (id: string): PageView => {
    const line = server.tree.pages.find((one) => one.id === id);
    if (!line) throw new ApiError("not_found", "This does not exist.");
    return {
      line,
      text: server.text,
      version: 2,
      revision: 5,
      ...(server.reviewDate && { reviewDate: server.reviewDate }),
      versions: [
        {
          number: 1,
          at: "2026-11-01T10:00:00Z",
          byId: "p2",
          title: id,
          text: "x",
        },
        {
          number: 2,
          at: "2026-12-01T10:00:00Z",
          byId: "p2",
          title: id,
          text: "y",
          note: "Late payments",
        },
      ],
      comments: server.comments,
      uses: [
        {
          at: "2026-12-01T10:00:00Z",
          agent: "builder",
          itemKind: "ticket",
          itemId: "t1",
          number: "PAY-131",
          title: "Refund button",
        },
      ],
      links:
        line.kind === "document"
          ? [{ kind: "idea", id: "i1", title: "IDEA-7 Refunds" }]
          : [{ kind: "page", id: "Glossary", title: "Glossary" }],
    };
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (path === "/apps")
        return [{ id: "a1", name: "Payments", archived: false }];
      if (path === "/people")
        return [
          { id: "p1", name: "Robin Vale", roles: ["owner"], status: "active" },
          { id: "p2", name: "Kavya Rao", roles: ["lead"], status: "active" },
        ];
      if (method !== "GET") {
        if (server.no) throw new ApiError("wrong_step", server.no);
        server.sent.push({ path, method, body });
      }
      const at = path.replace("/apps/a1/knowledge", "");
      const [, id] = /^\/pages\/([^/]+)/.exec(at) ?? [];
      if (at.endsWith("/comments")) {
        server.comments = [
          ...server.comments,
          {
            id: "k2",
            personId: "p1",
            text: (body as { text: string }).text,
            createdAt: "2026-12-02T10:00:00Z",
          } as PageComment,
        ];
      }
      if (at.endsWith("/comments/k2"))
        server.comments = server.comments.slice(0, 1);
      if (at.endsWith("/read")) {
        const line = server.tree.pages.find((one) => one.id === id);
        if ((body as { accept: boolean }).accept && line)
          line.state = "current";
      }
      if (id && !at.endsWith("/read"))
        return structuredClone(viewOf(decodeURIComponent(id)));
      if (at === "/folders")
        server.tree.folders.push({
          id: "f2",
          ...(body as { name: string; parent: string }),
          revision: 1,
          holds: true,
        });
      const [gap] = server.tree.gaps;
      if (at === "/gaps/g1") {
        const change = body as { dismissed?: boolean; assignedId?: string };
        if (change.dismissed) server.tree.gaps = [];
        if (change.dismissed === false) server.tree.gaps = tree().gaps;
        if (change.assignedId && gap) gap.assignedId = change.assignedId;
      }
      if (at === "/gaps/g1/draft" && gap) gap.writing = true;
      if (at.startsWith("?find=")) {
        const pages = server.tree.pages
          .slice(0, 1)
          .map((one) => ({ ...one, found: "…R1 is late…" }));
        return structuredClone({ ...server.tree, pages });
      }
      return structuredClone(server.tree);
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
    open: async (at = "", me: Me = owner) => {
      const view = show(
        <SessionContext value={session}>
          <Knowledge />
        </SessionContext>,
        me,
      );
      frame.go(`/knowledge${at}`);
      await screen.findByRole("tree");
      return view;
    },
  };
}

const press = (name: string | RegExp) =>
  userEvent.click(screen.getByRole("button", { name }));
const entry = (name: RegExp) => screen.queryByRole("treeitem", { name });
const gap = () => within(screen.getByRole("listitem", { name: /reasons/ }));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("counts what is in a folder, and leaves out what does not fit", () => {
  const { folders, pages } = tree();
  const all = toNodes({ folders, pages }, undefined);
  expect(all.map(({ label, count }) => [label, count?.said])).toEqual([
    ["Acme · shared", "0 pages"],
    ["Product", "2 pages, 1 needs a look"],
    ["Engineering", "1 page, 1 needs a look"],
    ["Ideas", "1 page"],
  ]);
  const some = toNodes({ folders, pages }, (one) => one.id === "Payouts");
  expect(foldersIn(some)).toEqual(["folder:engineering", "folder:f1"]);
  expect(above(folders, "f1").map(({ id }) => id)).toEqual([
    "engineering",
    "f1",
  ]);
});

it("filters the tree, and searches titles at once and pages after that", async () => {
  await made().open();
  expect(entry(/^Glossary/)).not.toBeNull();
  await userEvent.click(screen.getByRole("radio", { name: "Mine" }));
  expect(entry(/^Glossary/)).toBeNull();
  expect(entry(/^Payouts In review/)).not.toBeNull();
  await userEvent.click(screen.getByRole("radio", { name: "Needs a look" }));
  expect(entry(/^Old rules Out of date/)).not.toBeNull();
  await userEvent.click(screen.getByRole("radio", { name: "All" }));
  await userEvent.type(screen.getByRole("searchbox"), "late");
  screen.getByText(/this may be a gap worth writing/);
  await waitFor(() => expect(entry(/^Glossary …R1 is late…/)).not.toBeNull());
});

it("opens and closes all folders", async () => {
  await made().open();
  await press("Expand all");
  expect(entry(/^Payouts/)).not.toBeNull();
  await press("Collapse");
  expect(entry(/^Glossary/)).toBeNull();
});

it("counts on the overview what needs a look", async () => {
  await made().open();
  await press(/^1 Need review/);
  expect(
    screen.getByRole<HTMLElement>("radio", { name: "Needs a look" }),
  ).toHaveProperty("ariaChecked", "true");
  screen.getByText(
    "6 searches by the Builder and the Tester · belongs in Product",
  );
  expect(screen.queryByRole("button", { name: /Imported/ })).toBeNull();
  const review = within(
    screen.getByRole("region", { name: "Needs your review" }),
  );
  await userEvent.click(review.getByRole("button", { name: "Payouts" }));
  await screen.findByRole("heading", { level: 1, name: "Payouts" });
  expect(frame.address).toBe("/knowledge?page=Payouts");
});

it("dismisses a gap, and takes that back", async () => {
  const { server, open } = made();
  await open();
  await userEvent.click(gap().getByRole("button", { name: "Dismiss" }));
  await screen.findByText(/^No gaps in the last 30 days/);
  expect(server.sent).toEqual([
    {
      path: "/apps/a1/knowledge/gaps/g1",
      method: "PUT",
      body: { revision: 2, dismissed: true },
    },
  ]);
  await press("Undo");
  await waitFor(() => gap());
});

it("asks somebody to write what is missing", async () => {
  const { open } = made();
  await open();
  await userEvent.click(gap().getByRole("button", { name: "Assign" }));
  await userEvent.click(screen.getByRole("button", { name: /Kavya Rao/ }));
  await gap().findByText(/Kavya Rao writes it/);
});

it("lets an agent write what is missing", async () => {
  const { server, open } = made();
  await open();
  await userEvent.click(gap().getByRole("button", { name: /^Draft it/ }));
  await gap().findByRole("button", { name: /Drafting/ });
  expect(server.sent[0]?.path).toBe("/apps/a1/knowledge/gaps/g1/draft");
  expect(gap().queryByRole("button", { name: "Dismiss" })).toBeNull();
});

it("says why no page came, and tries again", async () => {
  const { server, open } = made();
  server.tree.gaps = tree().gaps.map((one) => ({
    ...one,
    failed: "The tool stopped.",
  }));
  await open();
  gap().getByText("No page came: The tool stopped.");
  server.no = "An agent writes this page already.";
  await userEvent.click(gap().getByRole("button", { name: "Try again" }));
  await gap().findByRole("alert");
});

it("shows a page as text that never runs, with what is known of it", async () => {
  await made().open("?page=Glossary");
  await screen.findByRole("heading", { level: 1, name: "Glossary" });
  screen.getByRole("heading", { name: "Codes" });
  expect(document.querySelector("img[onerror]")).toBeNull();
  screen.getByText("Is <b>R2</b> gone?");
  screen.getByText("Last edited by Kavya Rao, 1 Dec.");
  const about = within(
    screen.getByRole("complementary", { name: "About this page" }),
  );
  expect(about.getAllByRole("listitem").map((one) => one.textContent)).toEqual([
    "OwnerKavya Rao",
    "FolderProduct",
    "Version2",
    "Review byNo date",
    expect.stringMatching(/^PAY-131 · Refund buttonBuilder · /),
    expect.stringMatching(/^v2Late paymentsKavya Rao · /),
    expect.stringMatching(/^v1First versionKavya Rao · /),
    "Glossary",
  ]);
  await userEvent.click(about.getByRole("button", { name: /PAY-131/ }));
  expect(frame.address).toBe("/tickets/PAY-131");
});

it("comments below a page, and deletes an own comment", async () => {
  const { server, open } = made();
  await open("?page=Glossary");
  const field = await screen.findByRole("textbox", { name: "Comment" });
  const button = screen.getByRole<HTMLButtonElement>("button", {
    name: "Comment",
  });
  expect(button.disabled).toBe(true);
  await userEvent.type(field, " R2 too ");
  server.no = "The app is archived.";
  await userEvent.click(button);
  await screen.findByText("Not sent. The app is archived.");
  server.no = undefined;
  await userEvent.click(button);
  await screen.findByText("R2 too");
  expect(field).toHaveProperty("value", "");
  await press("Delete");
  await waitFor(() => expect(screen.queryByText("R2 too")).toBeNull());
});

it("lets nobody use a draft before a yes", async () => {
  const { server, open } = made();
  await open("?page=Payouts");
  await screen.findByText(/no agent uses it before your yes/);
  await press("Throw away");
  within(screen.getByRole("alertdialog")).getByText(/The gap is open again/);
  await userEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Cancel",
    }),
  );
  await press("Accept it");
  await screen.findByText("Current");
  expect(server.sent).toEqual([
    {
      path: "/apps/a1/knowledge/pages/Payouts/read",
      method: "PUT",
      body: { revision: 5, accept: true },
    },
  ]);
});

it("says that a page may be old", async () => {
  const { server, open } = made();
  server.reviewDate = "2026-12-01";
  await open("?page=Old%20rules");
  await screen.findByText(/^Somebody wanted to look at this again until 1 Dec/);
});

it("leads from the document of an idea to the idea", async () => {
  await made().open("?page=Brief");
  await userEvent.click(
    await screen.findByRole("button", { name: "Open the idea" }),
  );
  expect(frame.address).toBe("/ideas/IDEA-7");
});

it("says when a page is gone", async () => {
  await made().open("?page=None");
  await screen.findByText("This page does not open");
  await press("Go to the overview");
  await screen.findByRole("heading", { name: "What agents and people know" });
});

it("makes a folder, and moves one without its own inside", async () => {
  const { server, open } = made();
  await open("?folder=f1");
  await screen.findByRole("heading", { level: 1, name: "Runbooks" });
  await press("Rename or move");
  const dialog = () =>
    within(
      screen.getByRole("dialog", { name: /^(Rename or move|New folder)$/ }),
    );
  await userEvent.click(
    dialog().getByRole("button", { name: "In Engineering" }),
  );
  // Neither itself, nor what all apps share, nor what the app fills.
  const places = within(
    screen.getByRole("dialog", { name: "In which folder?" }),
  );
  expect(places.getAllByRole("button").map((one) => one.textContent)).toEqual([
    "Product ",
    "Engineering ",
  ]);
  await userEvent.click(places.getByRole("button", { name: "Product" }));
  await userEvent.click(dialog().getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent[0]).toEqual({
    path: "/apps/a1/knowledge/folders/f1",
    method: "PUT",
    body: { name: "Runbooks", parent: "product", revision: 4 },
  });
  await userEvent.click(
    within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
      "button",
      { name: "New folder" },
    ),
  );
  await userEvent.type(dialog().getByRole("textbox"), "Nights");
  await userEvent.click(
    dialog().getByRole("button", { name: "Make the folder" }),
  );
  await screen.findByRole("heading", { level: 1, name: "Nights" });
  screen.getByText("This folder is empty");
});

it("offers nothing to those who may only look, but lets them comment", async () => {
  const { server, open } = made();
  const view = await open("", person(["developer"]));
  expect(gap().queryAllByRole("button")).toEqual([]);
  expect(screen.queryByRole("button", { name: "New folder" })).toBeNull();
  screen.getByText(/can dismiss them, or ask somebody to write the page/);
  view.unmount();
  // Who was asked to write it may let an agent do it.
  server.tree.gaps = tree().gaps.map((one) => ({ ...one, assignedId: "p1" }));
  await made().open("?page=Glossary", person(["developer"]));
  await screen.findByRole("textbox", { name: "Comment" });
});

it("lets who was asked to write a page have it drafted", async () => {
  const { server, open } = made();
  server.tree.gaps = tree().gaps.map((one) => ({ ...one, assignedId: "p1" }));
  await open("", person(["developer"]));
  gap().getByText(/you write it/);
  expect(
    gap()
      .getAllByRole("button")
      .map((one) => one.textContent),
  ).toEqual(["Draft it with an agent"]);
});

it("hides owners and Mine from a person who works alone", async () => {
  await made().open("?page=Glossary", person(["owner"], { alone: true }));
  expect(screen.queryByRole("radio", { name: "Mine" })).toBeNull();
  await screen.findByText("Last edited, 1 Dec.");
  expect(screen.queryByText("Owner")).toBeNull();
  await press("Overview");
  await screen.findByText(/6 searches/);
  expect(gap().queryByRole("button", { name: "Assign" })).toBeNull();
});

it("keeps what was loaded without a connection, and sends nothing", async () => {
  await made(false).open("?page=Glossary");
  screen.getByText("You see what was loaded last.");
  const field = await screen.findByRole("textbox", { name: "Comment" });
  await userEvent.type(field, "Later");
  expect(screen.getByRole("button", { name: "Comment" })).toHaveProperty(
    "disabled",
    true,
  );
});
