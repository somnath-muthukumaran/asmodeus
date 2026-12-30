// @vitest-environment jsdom
import type { FirstWork, Me } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { connectionOf } from "../../lib/connection.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { Home } from "../../pages/home/Home.tsx";
import { chat, made as home, message } from "../../pages/home/testing.ts";
import { card, thing } from "../../pages/inbox/testing.ts";
import { TicketPage } from "../../pages/tickets/ticket/TicketPage.tsx";
import { run as runOf, world } from "../../pages/tickets/ticket/testing.ts";
import { Decision } from "../decision/Decision.tsx";
import { server as deciding } from "../decision/testing.ts";
import { frame, show, wait } from "../harness.tsx";
import { sayYesFirst, useFirstWork, WaitsForYes } from "./FirstWork.tsx";

vi.mock("../takeover/TakeOver.tsx", () => ({ TakeOver: () => null }));

const me = person(["owner"]);
const developer = person(["developer"]);

const sizes = ["small", "standard", "strong"] as const;
const asks = (part: Partial<FirstWork> = {}): FirstWork => ({
  needed: true,
  work: sizes.map((size) => ({
    size,
    provider: "codex",
    model: "gpt-5",
    priceKnown: true,
  })),
  quickFix: { low: 0.1, high: 0.6 },
  tools: [
    { provider: "codex", models: ["gpt-5"] },
    {
      provider: "claude",
      models: ["claude-sonnet-5-5"],
      reader: {
        size: "strong",
        provider: "codex",
        model: "gpt-5",
        priceKnown: false,
      },
    },
  ],
  ...part,
});

let first: FirstWork;
let sent: { path: string; body: unknown }[];
let no: ApiError | undefined;
let started: boolean[];
let looked: string[];
let other: () => FirstWork | Promise<FirstWork>;

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    if (method === "GET") {
      if (path === "/apps") return [{ id: "a1", name: "Green Apples" }];
      if (path.includes("?")) {
        looked.push(path);
        return await other();
      }
      return first;
    }
    sent.push({ path, body });
    if (no) {
      const refused = no;
      no = undefined;
      throw refused;
    }
    return { ...first, needed: false };
  },
} as unknown as Session["api"];

function session(online = true): Session {
  return {
    api,
    connection: online
      ? { state: "online" }
      : connectionOf({ online: false, server: false, alone: false }),
    outbox: {} as Session["outbox"],
    listen: () => () => {},
    last: new Map(),
  };
}

function Begin({ look = false }) {
  const work = useFirstWork();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void work.ready("a1", { show: look }).then((yes) => started.push(yes))
        }
      >
        Begin
      </button>
      {work.dialog}
    </>
  );
}

beforeEach(() => {
  start("/");
  first = asks();
  sent = [];
  no = undefined;
  started = [];
  looked = [];
  other = () => first;
});

async function press(name: string | RegExp) {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
}
const dialog = () => screen.getByRole("dialog");
const none = () => expect(screen.queryByRole("dialog")).toBeNull();

async function begin(who: Me = me, online = true, look = false) {
  show(
    <SessionContext value={session(online)}>
      <Begin look={look} />
    </SessionContext>,
    who,
  );
  await press("Begin");
}

describe("before the first work", () => {
  it("shows tools and the price, and starts on Not now", async () => {
    await begin();
    expect(
      screen.getByRole("dialog", {
        name: "Before agents begin in Green Apples",
      }),
    ).toBeTruthy();
    expect(dialog().textContent).toContain(
      "A quick fix will probably cost $0.10 to $0.60.",
    );
    expect(dialog().textContent).toContain(
      "Your code goes to the company behind the tool you choose.",
    );
    expect(dialog().textContent).not.toContain("also read by");
    expect(document.activeElement?.textContent).toBe("Not now");
    await userEvent.keyboard("{Enter}");
    await wait();
    none();
    expect(started).toEqual([false]);
    expect(sent).toEqual([]);
  });

  it("sends what was shown with the yes", async () => {
    await begin();
    await press("Yes, begin");
    const one = { provider: "codex", model: "gpt-5" };
    expect(sent).toEqual([
      {
        path: "/apps/a1/first-work",
        body: { models: { small: one, standard: one, strong: one } },
      },
    ]);
    expect(started).toEqual([true]);
    none();
  });

  it("shows who also reads the hardest work, and sends that too", async () => {
    await begin();
    await press(/^Hard work:/);
    await userEvent.click(screen.getByRole("button", { name: /Sonnet 5.5/ }));
    await wait();
    expect(dialog().textContent).toContain(
      "Hard work is also read by Codex with GPT-5.",
    );
    expect(dialog().textContent).toContain(
      "Price not known for Codex · GPT-5.",
    );
    expect(dialog().textContent).not.toContain("$0");
    await press("Yes, begin");
    expect(sent[0]?.body).toMatchObject({
      models: {
        strong: { provider: "claude", model: "claude-sonnet-5-5" },
      },
      reader: { provider: "codex", model: "gpt-5" },
    });
  });

  const picksClaude = async () => {
    await begin();
    await press(/^Hard work:/);
    await userEvent.click(screen.getByRole("button", { name: /Sonnet 5.5/ }));
    await wait();
  };

  it("works out the price of another choice before the yes", async () => {
    let answer = (_: FirstWork) => {};
    other = () =>
      new Promise((done) => {
        answer = done;
      });
    // Nobody reads the hardest work, so that only the price is open.
    first = asks({
      tools: asks().tools.map(({ provider, models }) => ({ provider, models })),
    });
    await picksClaude();
    expect(looked).toEqual([
      "/apps/a1/first-work?small=codex%2Fgpt-5&standard=codex%2Fgpt-5&strong=claude%2Fclaude-sonnet-5-5",
    ]);
    expect(dialog().textContent).toContain("Working out what a quick fix");
    const yes = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: "Yes, begin" });
    expect(yes().disabled).toBe(true);
    const before = asks();
    answer({
      ...before,
      quickFix: { low: 0.2, high: 0.9 },
      tools: before.tools.map(({ provider, models }) => ({ provider, models })),
      work: before.work.map((one) =>
        one.size === "strong"
          ? { ...one, provider: "claude", model: "claude-sonnet-5-5" }
          : one,
      ),
    });
    await wait();
    expect(dialog().textContent).toContain("$0.20 to $0.90.");
    expect(yes().disabled).toBe(false);
  });

  it("says when the price of another choice could not be worked out", async () => {
    other = () => Promise.reject(new Error("gone"));
    first = asks({
      tools: asks().tools.map(({ provider, models }) => ({ provider, models })),
    });
    await picksClaude();
    expect(dialog().textContent).toContain("could not be worked out.");
    expect(dialog().textContent).not.toContain("$");
  });

  it("says when a price is not known, never as nothing", async () => {
    first = asks({ quickFix: { low: 0, high: 0 } });
    await begin();
    expect(dialog().textContent).toContain("Price not known.");
    expect(dialog().textContent).not.toContain("$");
  });

  it("shows no amount to who may not see costs", async () => {
    const lead = person(["lead"]);
    await begin({ ...lead, access: { ...lead.access, costs: {} } });
    expect(dialog().textContent).not.toContain("cost");
  });

  it("shows the new state after a refusal and asks again", async () => {
    await begin();
    no = new ApiError("out_of_date", "A tool is not ready any more.");
    first = asks({
      work: sizes.map((size) => ({
        size,
        provider: "claude",
        model: "claude-sonnet-5-5",
        priceKnown: true,
      })),
    });
    await press("Yes, begin");
    expect(dialog().textContent).toContain("A tool is not ready any more.");
    expect(dialog().textContent).toContain("Claude Code · Sonnet 5.5");
    expect(started).toEqual([]);
    await press("Yes, begin");
    expect(started).toEqual([true]);
  });

  it("leads to Setup when nothing could work", async () => {
    first = asks({ work: [], waits: "No coding tool is ready." });
    await begin();
    expect(dialog().textContent).toContain("No coding tool is ready.");
    await press("Open Setup");
    expect(frame.address).toBe("/setup");
    expect(started).toEqual([false]);
  });

  it.each([
    ["nobody is asked any more", () => {}, me, true],
    ["there is no connection", () => {}, me, false],
    ["the person cannot start work", () => {}, developer, true],
  ])("goes on at once when %s", async (name, _, who, online) => {
    first = asks({ needed: name !== "nobody is asked any more" });
    await begin(who, online);
    none();
    expect(started).toEqual([true]);
  });

  it("shows who can say yes to who cannot", async () => {
    await begin(developer, true, true);
    expect(dialog().textContent).toContain("Codex · GPT-5");
    expect(dialog().textContent).toContain("can say yes.");
    expect(
      within(dialog()).queryByRole("button", { name: "Yes, begin" }),
    ).toBeNull();
    // The one in the footer, not the cross.
    await userEvent.click(
      within(dialog()).getAllByRole("button")[0] as Element,
    );
    await wait();
    expect(started).toEqual([false]);
  });

  it("lets who cannot say yes see it from the line under an item", async () => {
    show(
      <SessionContext value={session()}>
        <WaitsForYes appId="a1" />
      </SessionContext>,
      developer,
    );
    await wait();
    await press("See what would work");
    expect(dialog().textContent).toContain("can say yes.");
  });

  it("says that work waits for the yes, and takes it", async () => {
    const yes = vi.fn();
    show(
      <SessionContext value={session()}>
        <WaitsForYes appId="a1" name="Green Apples" onYes={yes} />
      </SessionContext>,
      me,
    );
    await wait();
    expect(document.body.textContent).toContain(
      "Waits for your yes to tool and model in Green Apples",
    );
    await press("Look and say yes");
    await press("Yes, begin");
    expect(yes).toHaveBeenCalled();
  });
});

describe("where work starts", () => {
  const chatting = async (at: string) => {
    start(at);
    const at1 = home();
    at1.server.chats = [chat(1, { appId: "a1" })];
    at1.server.answers["/apps/a1/first-work"] = first;
    return at1;
  };
  const open = async (at1: ReturnType<typeof home>, who: Me = me) => {
    show(
      <SessionContext value={at1.session}>
        <Home />
      </SessionContext>,
      who,
    );
    await wait();
  };

  it("holds back no message of who cannot say yes", async () => {
    const at1 = await chatting("/?chat=c1");
    await open(at1, developer);
    await userEvent.type(
      screen.getByRole("textbox", { name: "Reply to Asmodeus" }),
      "The total is wrong{Enter}",
    );
    await wait();
    none();
    expect(at1.server.sent.map((one) => one.path)).toEqual([
      "/chats/c1/messages",
    ]);
  });

  it("asks before a message goes to a chat of an app, and keeps it", async () => {
    const at1 = await chatting("/?chat=c1");
    await open(at1);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "Reply to Asmodeus",
    });
    await userEvent.type(box, "How does it work?{Enter}");
    await wait();
    await press("Not now");
    expect(box.value).toBe("How does it work?");
    expect(at1.server.sent).toEqual([]);
    await userEvent.type(box, "{Enter}");
    await wait();
    await press("Yes, begin");
    expect(at1.server.sent.map((one) => one.path)).toEqual([
      "/apps/a1/first-work",
      "/chats/c1/messages",
    ]);
    expect(box.value).toBe("");
  });

  it("asks before the yes to a wish", async () => {
    const at1 = await chatting("/?chat=c1");
    at1.server.messages = [
      message(1, {
        wishes: [
          { kind: "quick_fix", understood: "Fix it", risks: [], state: "open" },
        ],
      }),
    ];
    await open(at1);
    await press("Yes, do it");
    await press("Not now");
    expect(at1.server.sent).toEqual([]);
    await press("Yes, do it");
    await press("Yes, begin");
    expect(at1.server.sent.map((one) => one.path)).toEqual([
      "/apps/a1/first-work",
      "/messages/m1/wish",
    ]);
  });

  it("opens from a question that got no answer, and tries again", async () => {
    const at1 = await chatting("/?chat=c1");
    at1.server.messages = [
      message(1, { step: "failed", noAnswerBecause: sayYesFirst }),
    ];
    await open(at1);
    await press("See what will work");
    await press("Yes, begin");
    expect(at1.server.sent.at(-1)?.path).toBe("/messages/m1/again");
  });

  const ticketPage = async () => {
    start("/tickets/GA-1");
    const at1 = world();
    at1.server.firstWork = first;
    at1.server.runs = [runOf("j1", { state: "waiting_to_start" })];
    show(
      <SessionContext value={at1.session}>
        <TicketPage />
      </SessionContext>,
      me,
    );
    await wait();
    await wait();
    return at1;
  };

  it("says on a ticket that it waits, and asks before a question", async () => {
    const at1 = await ticketPage();
    expect(document.body.textContent).toContain(
      "Waits for your yes to tool and model",
    );
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "Ask about this ticket or give the agents an instruction",
    });
    await userEvent.type(box, "Why?{Enter}");
    await wait();
    await press("Not now");
    expect(box.value).toBe("Why?");
    expect(at1.server.sent).toEqual([]);
  });

  it("asks before an answer to a decision goes off", async () => {
    const at1 = deciding();
    const request = at1.session.api.request;
    at1.session.api.request = (async (path, init) =>
      init?.method === "POST"
        ? { needed: false }
        : request(path, init)) as typeof request;
    at1.world.answers["/apps/a1/first-work"] = first;
    at1.world.answers["/apps"] = [{ id: "a1", name: "Green Apples" }];
    const one = card("c1", "accept", thing("1", "Refunds"));
    show(
      <SessionContext value={at1.session}>
        <Decision card={one} now={Date.now()} />
      </SessionContext>,
      me,
    );
    await wait();
    await press("Accept");
    await press("Accept anyway");
    await press("Not now");
    expect(at1.world.sent).toEqual([]);
    await press("Accept");
    await press("Yes, begin");
    expect(at1.world.sent.map((sent) => sent.path)).toEqual([
      "/commands/decide",
    ]);
  });
});
