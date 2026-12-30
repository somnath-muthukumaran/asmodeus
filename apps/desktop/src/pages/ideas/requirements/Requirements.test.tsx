// @vitest-environment jsdom
import type {
  Document,
  DocumentComment,
  DocumentPart,
  Idea,
  InboxCard,
  Suggestion,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { show, wait } from "../../../parts/harness.tsx";
import { card, idea, made } from "../../tickets/testing.ts";
import { document } from "../../tickets/ticket/testing.ts";
import { Bring } from "./Bring.tsx";
import { Drafting } from "./Drafting.tsx";
import { Requirements } from "./Requirements.tsx";

const owner = person(["owner"]);
const qa = person(["qa"], { id: "p9" });

const part = (id: string, text: string): DocumentPart =>
  ({ id, text }) as DocumentPart;

const parts = [
  part("a", "## What was assumed"),
  part("b", "Shipping is refunded only when support chooses it."),
  part("c", "## What it must do"),
  part("d", "1. Support can refund part of a payment"),
  part("e", "2. Every refund has a reason"),
];
const text: Document = {
  ...document("r1", {
    type: "requirements",
    version: 2,
    state: "in_review",
    itemKind: "idea",
    itemId: "i7",
  }),
  content: parts.map((one) => one.text).join("\n\n"),
  parts,
  points: [
    { number: 1, text: "Support can refund part of a payment" },
    { number: 2, text: "Every refund has a reason" },
  ],
  facts: [{ text: "Shipping only when chosen", trust: "assumed" }],
} as Document;
const said = (id: string, more: Partial<DocumentComment> = {}) =>
  ({
    id,
    revision: 1,
    createdAt: "2026-03-09T10:00:00Z",
    updatedAt: "2026-03-09T10:00:00Z",
    documentId: "r1",
    version: 2,
    partId: "e",
    words: "Every refund has a reason",
    before: "",
    text: "Which reasons?",
    author: { kind: "person", id: "p2" },
    outdated: false,
    replies: [],
    ...more,
  }) as DocumentComment;

const pageText = () => window.document.body.textContent ?? "";

let world: ReturnType<typeof made>;
let sent: { path: string; body: Record<string, unknown> }[];
let comments: DocumentComment[];
let now: Document;
let suggestions: Suggestion[];
let old: Document[];

afterEach(cleanup);

beforeEach(() => {
  localStorage.clear();
  world = made();
  sent = [];
  comments = [];
  now = text;
  suggestions = [];
  old = [];
  const { api } = world.session;
  const read = api.request;
  const request = async (
    path: string,
    init?: { method?: string; body?: Record<string, unknown> },
  ) => {
    if (init?.method && init.method !== "GET") {
      sent.push({ path, body: init.body ?? {} });
      return { effect: "done" };
    }
    if (path.endsWith("/comments")) return comments;
    if (path.endsWith("/suggestions")) return suggestions;
    if (path.endsWith("/versions")) return [now, ...old];
    const version = Number(/versions\/(\d+)$/.exec(path)?.[1]);
    if (version) return old.find((one) => one.version === version);
    if (path.startsWith("/documents/")) return now;
    return read(path);
  };
  Object.assign(api, { request: request as typeof api.request });
});

async function open(who = owner, waits: InboxCard | null = waiting()) {
  start("/ideas/IDEA-7?tab=requirements");
  const may = who === owner;
  show(
    <SessionContext value={world.session}>
      <Requirements
        idea={idea(7) as Idea}
        document={now}
        card={waits ?? undefined}
        people={[]}
        mayChange={may}
        maySteer={may}
        at={undefined}
        who="Product and Owner can edit it."
        reload={() => {}}
      />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
}
const waiting = (): InboxCard => {
  const one = card("w1", "i7");
  return {
    ...one,
    decision: {
      ...one.decision,
      kind: "what",
      question: "Is this what you want?",
      versions: [{ documentId: "r1", version: 2, fingerprint: "f" }],
    },
  };
};
const press = async (name: RegExp | string) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const page = () => window.document.body.textContent ?? "";

describe("the requirements", () => {
  it("have an outline, numbered sections and points", async () => {
    await open();
    const outline = screen.getByRole("navigation", { name: "Sections" });
    expect(within(outline).getAllByRole("button")).toHaveLength(2);
    screen.getByRole("heading", { name: "1. What was assumed" });
    screen.getByRole("heading", { name: "2. What it must do" });
    expect(page()).toContain(
      "2 points, one yes for all of them · 1 assumption open",
    );
    await userEvent.click(
      within(outline).getByRole("button", { name: /What it must do/ }),
    );
    expect(window.document.activeElement?.textContent).toContain(
      "What it must do",
    );
  });

  it("send a comment on a section", async () => {
    await open();
    await press("Comment on What it must do");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Comment" }),
      "Good",
    );
    await userEvent.click(
      within(screen.getByRole("form", { name: "Comment" })).getByRole(
        "button",
        { name: "Comment" },
      ),
    );
    await wait();
    expect(sent).toMatchObject([
      {
        path: "/commands/comment-on-document",
        body: { documentId: "r1", partId: "d", text: "Good" },
      },
    ]);
  });

  it("count what is marked, and ask for changes instead of a yes", async () => {
    comments = [
      said("c1", { notRight: true, forClient: true }),
      said("c2"),
      said("c3", { resolvedAt: "2026-03-09T11:00:00Z" }),
    ];
    await open();
    expect(page()).toContain("1 point is marked “Not like this”");
    screen.getByRole("button", { name: "Ask for changes" });
    expect(screen.queryByRole("button", { name: "Decide" })).toBeNull();
    await press("What is left");
    screen.getByRole("menuitem", { name: "1 assumption to look at" });
    screen.getByRole("menuitem", { name: "1 comment is open" });
  });

  it("keep a comment whose words are gone", async () => {
    comments = [said("c1", { partId: "gone", outdated: true })];
    await open();
    screen.getByRole("heading", { name: "Comments on words that are gone" });
    expect(page()).toContain("Which reasons?");
  });

  it("save a changed list with its numbers", async () => {
    await open();
    await press("Edit What it must do");
    await press("Add a point");
    const fields = screen.getAllByRole("textbox");
    await userEvent.type(
      fields.at(-1) as HTMLElement,
      "A refund can be undone",
    );
    await press("Save");
    expect(sent).toHaveLength(1);
    const content = String(sent[0]?.body.content);
    expect(content).toContain("## What was assumed");
    expect(content).toContain("3. A refund can be undone");
  });

  it("can be read and commented on, not changed, by others", async () => {
    await open(qa);
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Decide" })).toBeNull();
    expect(page()).toContain("Product and Owner can edit it. You can comment.");
    screen.getByRole("button", { name: "Comment on What it must do" });
  });

  it("say that an answer can still be taken back", async () => {
    const one = waiting();
    await open(owner, {
      ...one,
      decision: {
        ...one.decision,
        state: "done",
        effectiveAt: new Date(Date.now() + 10_000).toISOString(),
      },
    });
    expect(page()).toContain("The answer is in. It counts in a moment.");
    expect(screen.queryByRole("button", { name: "Decide" })).toBeNull();
    await press("Open the decision");
    screen.getByRole("dialog", { name: "Is this what you want?" });
  });

  it("say that an edit after the yes starts a new version", async () => {
    now = { ...text, state: "signed" };
    await open(owner, null);
    expect(page()).toContain("v2 is signed. An edit starts a new version.");
    screen.getByRole("button", { name: "Edit What it must do" });
  });
});

describe("requirements of one's own", () => {
  const bring = async () => {
    show(
      <SessionContext value={world.session}>
        <Bring idea={idea(7) as Idea} onClose={() => {}} onDone={() => {}} />
      </SessionContext>,
      owner,
    );
    await wait();
  };

  it("are read from a file and handed in", async () => {
    await bring();
    await press("Hand it in");
    expect(page()).toContain("Paste the text or choose a file.");
    await userEvent.upload(
      screen.getByLabelText("Choose a file"),
      new File(["1. Refund a part"], "mine.md", { type: "text/markdown" }),
    );
    await wait();
    await press("Hand it in");
    expect(sent).toMatchObject([
      {
        path: "/commands/bring-document",
        body: { type: "requirements", content: "1. Refund a part" },
      },
    ]);
  });

  it("refuse a file that is not text", async () => {
    await bring();
    await userEvent.upload(
      screen.getByLabelText("Choose a file"),
      new File([new Uint8Array([80, 75, 0, 0, 255])], "mine.txt", {
        type: "text/plain",
      }),
    );
    await wait();
    expect(page()).toContain("This file is not plain text.");
    expect(sent).toEqual([]);
  });
});

const signedBefore = () => {
  const before = [parts[0], parts[1], parts[2], part("d", "1. All at once")];
  old = [
    {
      ...text,
      version: 1,
      state: "signed",
      parts: before,
      content: before.map((one) => one?.text).join("\n\n"),
    } as Document,
  ];
};
const suggested = (more: Partial<Suggestion> = {}) =>
  ({
    id: "s1",
    revision: 1,
    documentId: "r1",
    kind: "change",
    partId: "e",
    was: "2. Every refund has a reason",
    text: "2. Every refund has a reason from a list",
    why: "Free words cannot be counted.",
    suggestedBy: "agent",
    state: "open",
    outdated: false,
    ...more,
  }) as Suggestion;

describe("versions", () => {
  it("there is nothing to choose with only one", async () => {
    await open();
    expect(screen.queryByRole("button", { name: /Compare/ })).toBeNull();
  });

  it("an older one is read only, and says that it is in use", async () => {
    signedBefore();
    await open();
    expect(pageText()).toContain("v1 is in use until this one is signed");
    await userEvent.click(screen.getByRole("button", { name: /^Version 2/ }));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "v1 · in use until v2 is signed" }),
    );
    await wait();
    const old = screen.getByRole("article", { name: "Requirements, v1" });
    expect(old.textContent).toContain("All at once");
    expect(pageText()).toContain("It is in use until v2 is signed.");
    expect(screen.queryByRole("button", { name: "Decide" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Go to v2" }));
    expect(screen.getByRole("button", { name: "Decide" })).toBeTruthy();
  });

  it("two are compared, only what changed at first", async () => {
    signedBefore();
    await open();
    await userEvent.click(
      screen.getByRole("button", { name: "Compare with v1" }),
    );
    await wait();
    const both = screen.getByRole("article", {
      name: "Requirements, v1 and v2",
    });
    expect(both.textContent).not.toContain("Shipping is refunded only");
    expect(pageText()).toContain("2 places are different in v2.");
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Only what changed" }),
    );
    expect(both.textContent).toContain("Shipping is refunded only");
    await userEvent.click(
      screen.getByRole("button", { name: "Stop comparing" }),
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("suggestions", () => {
  it("stand below their part, and each one is accepted or rejected", async () => {
    suggestions = [suggested()];
    await open();
    const one = screen.getByRole("region", { name: /The agent suggests/ });
    expect(one.textContent).toContain("Free words cannot be counted.");
    expect(pageText()).toContain("1 suggestion open");
    expect(
      screen.getByRole("button", { name: "Go to the suggestion" }),
    ).toBeTruthy();
    await userEvent.click(within(one).getByRole("button", { name: "Accept" }));
    expect(sent.at(-1)).toMatchObject({
      path: "/commands/answer-suggestion",
      body: { suggestionId: "s1", accept: true },
    });
    await userEvent.click(within(one).getByRole("button", { name: "Reject" }));
    await userEvent.type(screen.getByRole("textbox"), "Free words are fine");
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(sent.at(-1)?.body).toMatchObject({
      accept: false,
      why: "Free words are fine",
    });
  });

  it("whoever may not change the text only reads them", async () => {
    suggestions = [suggested()];
    await open(qa);
    expect(screen.getByText(/suggests this/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("one that was answered is gone, and one that lost its part stays in reach", async () => {
    suggestions = [
      suggested({ state: "rejected" }),
      suggested({ id: "s2", partId: "gone", outdated: true }),
    ];
    await open();
    const all = screen.getAllByRole("region", { name: /The agent suggests/ });
    expect(all).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
  });

  it("an instruction goes to the agent with the text that it is about", async () => {
    await open();
    await userEvent.click(
      screen.getByRole("button", { name: "Ask the agent" }),
    );
    await userEvent.type(screen.getByRole("textbox"), "Shorter");
    await userEvent.click(
      screen.getByRole("radio", { name: "Suggest changes" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(sent.at(-1)).toMatchObject({
      path: "/ideas/i7/messages",
      body: { kind: "instruction", documentId: "r1" },
    });
  });
});

it("says before the yes which tickets it marks as out of date", async () => {
  now = {
    ...text,
    affects: [
      { id: "t1", number: "PAY-1", title: "Refunds", changes: ["Point 1"] },
    ],
  };
  await open();
  expect(pageText()).toContain("A yes marks 1 ticket as out of date");
});

describe("while it is written", () => {
  const draft = { text: "## Goal\n\nPay later", section: "Checks" };
  it("shows what is finished, names the section and can be stopped", async () => {
    let stopped = 0;
    show(
      <Drafting
        draft={draft}
        version={1}
        state="writing"
        onStop={() => {
          stopped++;
        }}
      />,
      owner,
    );
    expect(pageText()).toContain("Pay later");
    expect(screen.getByRole("status").textContent).toBe(
      "The agent writes “Checks” now.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Stop writing" }));
    expect(stopped).toBe(1);
  });

  it("goes on after a stop, and offers nothing to those who may not", () => {
    show(
      <Drafting
        draft={draft}
        version={1}
        state="stopped"
        onResume={() => {}}
      />,
      owner,
    );
    expect(pageText()).toContain("The finished ones stay");
    expect(screen.getByRole("button", { name: "Go on writing" })).toBeTruthy();
    cleanup();
    show(<Drafting draft={draft} version={1} state="writing" />, qa);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says that nothing finished is lost when it failed", () => {
    show(<Drafting draft={draft} version={1} state="failed" />, owner);
    expect(pageText()).toContain("Everything it finished is kept.");
  });
});
