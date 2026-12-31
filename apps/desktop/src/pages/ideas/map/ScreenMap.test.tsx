// @vitest-environment jsdom
import type {
  Document,
  DocumentComment,
  Idea,
  InboxCard,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { show, wait } from "../../../parts/harness.tsx";
import { card, idea, made } from "../../tickets/testing.ts";
import { document } from "../../tickets/ticket/testing.ts";
import { ScreenMap } from "./ScreenMap.tsx";

const design = person(["design"]);
const qa = person(["qa"], { id: "p9" });
const map = {
  ...document("m1", {
    type: "screen_map",
    version: 1,
    state: "in_review",
    itemKind: "idea",
    itemId: "i7",
  }),
  content: "# The map\n\nDisputes get a place of their own.",
  menu: [
    { id: "M1", name: "Payments" },
    { id: "M2", name: "Refunds list", under: "M1" },
  ],
  screens: [
    {
      id: "S1",
      name: "Refunds list",
      change: "changed",
      why: "A link",
      of: "M2",
    },
    {
      id: "S2",
      name: "Disputes",
      change: "new",
      why: "In the menu",
      under: "M1",
    },
  ],
} as Document;
const said = (id: string, more: Partial<DocumentComment> = {}) =>
  ({
    id,
    revision: 1,
    createdAt: "2026-03-09T10:00:00Z",
    updatedAt: "2026-03-09T10:00:00Z",
    documentId: "m1",
    version: 1,
    partId: "S2",
    words: "Disputes",
    text: "Next to Payments?",
    personId: "p2",
    outdated: false,
    replies: [],
    ...more,
  }) as DocumentComment;

let world: ReturnType<typeof made>;
let sent: { path: string; body: Record<string, unknown> }[];
let comments: DocumentComment[];
let now: Document;
let broken: boolean;

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  world = made();
  sent = [];
  comments = [];
  now = map;
  broken = false;
  const { api } = world.session;
  const read = api.request;
  Object.assign(api, {
    request: async (
      path: string,
      init?: { method?: string; body?: Record<string, unknown> },
    ) => {
      if (init?.method && init.method !== "GET") {
        sent.push({ path, body: init.body ?? {} });
        return { effect: "done" };
      }
      if (path.endsWith("/comments")) return comments;
      if (path === "/documents/m1") {
        if (broken) throw new Error("no");
        return now;
      }
      return read(path);
    },
  });
});

const asks = (): InboxCard => {
  const one = card("c1", "i7", [design.person.id]);
  const decision = { ...one.decision, mayDecide: ["design" as const] };
  return { ...one, decision: { ...decision, kind: "look", itemKind: "idea" } };
};

async function open(
  more: Partial<Parameters<typeof ScreenMap>[0]> = {},
  who = design,
) {
  start("/ideas/IDEA-7?tab=map");
  show(
    <SessionContext value={world.session}>
      <ScreenMap
        idea={idea(7) as Idea}
        document={now}
        card={undefined}
        people={[]}
        mayChange={false}
        at={undefined}
        reload={() => {}}
        {...more}
      />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
}
const text = () => window.document.body.textContent ?? "";
const place = (name: string) => screen.getByRole("region", { name });

describe("the screen map", () => {
  it("shows the menu today beside the menu with the idea", async () => {
    await open();
    expect(place("Today").textContent).toBe("TodayPaymentsRefunds list");
    const after = place("With this idea").textContent;
    for (const words of ["Refunds listA linkChanged", "DisputesIn the menuNew"])
      expect(after).toContain(words);
    expect(text()).toContain("1 new screen and 1 screen changes");
  });

  it("says where it stands, and offers the decision to who takes it", async () => {
    await open();
    expect(text()).toContain("v1 · It is still being made");
    cleanup();
    now = { ...map, state: "signed" };
    await open();
    expect(text()).toContain("v1 · Approved");
    cleanup();
    await open({ at: "Being changed. An agent works on it" });
    expect(text()).toContain("v1 · Being changed.");
    expect(screen.queryByRole("button", { name: "Decide" })).toBeNull();
    cleanup();
    await open({ card: asks() });
    expect(text()).toContain("v1 · You decide");
    await userEvent.click(screen.getByRole("button", { name: "Decide" }));
    await wait();
    screen.getByRole("dialog", { name: "Menu and screens" });
    cleanup();
    await open({ card: asks() }, qa);
    expect(screen.queryByRole("button", { name: "Decide" })).toBeNull();
  });

  it("keeps a comment about a row or about the whole map", async () => {
    comments = [
      said("a"),
      said("b", { partId: "map", words: "The whole map" }),
    ];
    await open();
    screen.getByText("About Disputes");
    screen.getByText("About the whole map", { selector: "p, span, div" });
    const box = () => screen.getByRole("textbox", { name: /^About/ });
    await userEvent.type(box(), "Fine");
    await userEvent.click(screen.getByRole("button", { name: "Comment" }));
    await wait();
    expect(sent[0]?.path).toBe("/commands/comment-on-document");
    expect(sent[0]?.body).toMatchObject({ partId: "map", text: "Fine" });

    await userEvent.click(
      screen.getByRole("button", { name: "Comment on Disputes, 1 so far" }),
    );
    expect(window.document.activeElement).toBe(box());
    await userEvent.type(
      screen.getByRole("textbox", { name: "About Disputes" }),
      "Yes{Enter}",
    );
    await wait();
    expect(sent[1]?.body).toMatchObject({
      partId: "S2",
      words: "Disputes",
      text: "Yes",
    });
  });

  it("names the other ideas that change the same screen", async () => {
    now = {
      ...map,
      sameScreens: [
        { screenId: "M2", ideaId: "i9", number: "IDEA-9", title: "Reasons" },
      ],
    };
    await open();
    const row = within(place("With this idea"))
      .getByText("Refunds list")
      .closest("li") as HTMLElement;
    expect(row.textContent).toContain("Also changed by IDEA-9 Reasons");
    await userEvent.click(within(row).getByRole("button", { name: /IDEA-9/ }));
    expect(location.pathname).toBe("/ideas/IDEA-9");
  });

  it("says when it does not come, or when nobody listed the screens", async () => {
    broken = true;
    await open();
    broken = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await wait();
    place("Today");
    cleanup();
    const { menu: _, ...old } = map;
    now = old as Document;
    await open();
    expect(place("Today").textContent).toContain("Nobody has listed");
  });
});
