// @vitest-environment jsdom
import type {
  Connection,
  FirstWork,
  Me,
  Message,
  ProductSuggestion,
} from "@asmodeus/contracts";
import { fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type { Api, ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { frame, show, wait } from "../../parts/harness.tsx";
import { folderOf, NewProduct } from "./NewProduct.tsx";

const owner = person(["owner"]);
const strong = { provider: "claude", model: "claude-sonnet-5-5" };
const flash = { provider: "codex", model: "gpt-6-luna" };
const pots: ProductSuggestion = {
  name: "Pots",
  understood: "A page where members write down their pots.",
  technology: "Next.js with PostgreSQL",
  why: "People open it in a browser.",
  named: false,
  starter: true,
  kind: "opens",
  missing: [],
  needs: [],
};

let work: FirstWork;
let asked: string[];
let messages: Message[];
let connection: Connection;
let sent: { path: string; body: unknown }[];
let no: ApiError | undefined;

const message = (part: Partial<Message>): Message => ({
  id: "m1",
  createdAt: "2026-12-31T10:00:00Z",
  updatedAt: "2026-12-31T10:00:00Z",
  revision: 1,
  chatId: "c1",
  text: "",
  ...part,
});
const mine = message({ personId: "p1", step: "done", text: "A pottery club" });
const suggests = (part: Partial<ProductSuggestion> = {}, id = "m2") =>
  message({ id, text: "Here it is.", suggestion: { ...pots, ...part } });

beforeEach(() => {
  start("/new-product");
  work = {
    needed: true,
    work: [
      { size: "small", ...flash, priceKnown: true },
      { size: "standard", ...flash, priceKnown: true },
      { size: "strong", ...strong, priceKnown: true },
    ],
    basePrice: { low: 1, high: 3 },
    quickFix: { low: 0.2, high: 0.5 },
    tools: [
      {
        provider: "claude",
        models: [strong.model],
        reader: { size: "strong", ...flash, priceKnown: true },
      },
      { provider: "codex", models: [flash.model] },
    ],
  };
  asked = [];
  messages = [mine];
  connection = {
    id: "k1",
    from: "~/pots",
    state: "changing",
    repositories: [],
  };
  sent = [];
  no = undefined;
});

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    if (method === "GET") {
      if (path === "/apps") return [{ id: "a1", name: "Billing", key: "BIL" }];
      if (path === "/chats/c1/messages") return messages;
      if (path === "/connections/k1") {
        if (no) throw no;
        return connection;
      }
      asked.push(path);
      return work;
    }
    sent.push({ path, body });
    if (no) throw no;
    return path === "/chats" ? { id: "c1" } : connection;
  },
} as unknown as Api;

async function open(who: Me = owner, online = true) {
  const outbox = new Outbox(api, who.person.id, () => {});
  if (online) outbox.start();
  const session: Session = {
    api,
    connection: online
      ? { state: "online" }
      : connectionOf({ online: false, server: false, alone: false }),
    outbox,
    listen: () => () => {},
    last: new Map(),
  };
  const view = show(
    <SessionContext value={session}>
      <NewProduct />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}
const begun = () =>
  localStorage.setItem(
    "asmodeus.draft.p1.new-product",
    JSON.stringify({ chat: "c1" }),
  );
const text = () => document.body.textContent ?? "";
const button = (name: string | RegExp) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const press = async (name: string | RegExp) => {
  await userEvent.click(button(name));
  await wait();
};

describe("what to build", () => {
  it("is said in a sentence, and it says who reads it", async () => {
    await open();
    expect(text()).toContain("Codex · GPT-6-luna reads what you write");
    expect(button("Continue").disabled).toBe(true);
    await press("A refund tracker for our support team");
    messages = [message({ personId: "p1", step: "waiting", text: "x" })];
    await press("Continue");
    expect(sent[0]).toMatchObject({
      path: "/chats",
      body: {
        newProduct: true,
        text: "A refund tracker for our support team",
      },
    });
    expect(text()).toContain("Thinking about how to build it");
    await press("Stop");
    expect(sent.at(-1)?.path).toBe("/messages/m1/stop");
  });

  it("needs a tool first", async () => {
    work = { needed: true, waits: "No tool is ready.", work: [], tools: [] };
    await open();
    expect(text()).toContain("No tool is ready.");
    await press("Open Setup");
    expect(frame.address).toBe("/setup");
  });

  it("is only for those who may begin, and waits without a connection", async () => {
    const view = await open(person(["developer"]));
    expect(text()).toContain("can start a new product.");
    view.unmount();
    begun();
    messages = [mine, suggests()];
    await open(owner, false);
    expect(button("Yes, begin").disabled).toBe(true);
  });

  it("asks what it has to know", async () => {
    begun();
    messages = [mine, message({ id: "m2", text: "Who uses it?" })];
    await open();
    expect(text()).toContain("Who uses it?");
    fireEvent.change(screen.getByLabelText("Your answer"), {
      target: { value: "Members" },
    });
    await press("Send");
    expect(sent.at(-1)).toMatchObject({
      path: "/chats/c1/messages",
      body: { text: "Members" },
    });
  });

  it("says why there is no answer, and tries again", async () => {
    begun();
    messages = [
      { ...mine, step: "failed", noAnswerBecause: "It took too long." },
    ];
    await open();
    expect(text()).toContain("It took too long.");
    await press("Try again");
    expect(sent.at(-1)?.path).toBe("/messages/m1/again");
  });
});

describe("the suggestion", () => {
  beforeEach(begun);

  it("begins only after the yes, and with what was seen", async () => {
    messages = [mine, suggests()];
    await open();
    for (const words of [
      "Next.js with PostgreSQL",
      "People open it in a browser.",
      "The starter costs nothing.",
      "A small change later costs about $0.20 to $0.50.",
      "Hard work is also read by Codex",
    ]) {
      expect(text()).toContain(words);
    }
    expect(sent).toEqual([]);
    await press("Yes, begin");
    expect(sent).toEqual([
      {
        path: "/new-product",
        body: {
          messageId: "m2",
          name: "Pots",
          key: "POT",
          strategy: "prototype",
          place: "~/pots",
          models: { small: flash, standard: flash, strong },
          reader: flash,
        },
      },
    ]);
    expect(text()).toContain("Making the folder ~/pots");
    connection = { ...connection, state: "found", appId: "a2" };
    await wait(1100);
    expect(text()).toContain("It has begun");
    expect(localStorage.getItem("asmodeus.draft.p1.new-product")).toBeNull();
    await press("Open it");
    expect(frame.address).toBe("/");
  });

  it("shows the price of the base, and another one for another choice", async () => {
    messages = [mine, suggests({ starter: false, technology: "Go" })];
    await open();
    expect(text()).toContain("The base will probably cost $1 to $3.");
    await userEvent.click(
      screen.getByRole("radio", { name: /Customers depend on it/ }),
    );
    await wait();
    expect(asked.at(-1)).toContain("strategy=production");
    work = { ...work, priceNotKnown: true };
    await press(/^Hard work/);
    await userEvent.click(
      screen.getByRole("button", { name: "Codex · GPT-6-luna" }),
    );
    await wait();
    expect(asked.at(-1)).toContain("strong=codex%2Fgpt-6-luna");
    expect(text()).toContain("The price is not known");
  });

  it("takes another technology", async () => {
    messages = [mine, suggests()];
    await open();
    await press("Choose another technology, or change something");
    expect(screen.queryByRole("button", { name: "Yes, begin" })).toBeNull();
    fireEvent.change(screen.getByLabelText("What should be different?"), {
      target: { value: "Use Django" },
    });
    messages = [
      mine,
      suggests(),
      { ...mine, id: "m3", text: "Use Django" },
      suggests({ technology: "Django", name: "Club" }, "m4"),
    ];
    await press("Send");
    expect(sent.at(-1)).toMatchObject({ body: { text: "Use Django" } });
    expect(text()).toContain("Django");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "Club",
    );
  });

  it("offers no yes when this computer cannot build it", async () => {
    messages = [
      mine,
      suggests({
        cannot: "Swift needs Xcode, and this computer does not have it.",
        missing: [{ name: "Xcode", command: "xcode-select --install" }],
      }),
    ];
    await open();
    expect(screen.getByRole("alert").textContent).toContain("Swift needs");
    expect(text()).toContain("xcode-select --install");
    expect(screen.queryByRole("button", { name: "Yes, begin" })).toBeNull();
    await press("I installed it, look again");
    expect(sent.at(-1)?.path).toBe("/chats/c1/messages");
  });

  it("says why it was not made, and can be tried again", async () => {
    messages = [mine, suggests({ name: "Billing" })];
    await open();
    expect(text()).toContain("There is already an app with this name.");
    expect(button("Yes, begin").disabled).toBe(true);
    await userEvent.clear(screen.getByLabelText("Name"));
    await userEvent.type(screen.getByLabelText("Name"), "Clay Pots");
    expect((screen.getByLabelText("Folder") as HTMLInputElement).value).toBe(
      "~/clay-pots",
    );
    connection = {
      ...connection,
      state: "failed",
      reason: "This folder is not empty.",
    };
    await press("Yes, begin");
    await wait();
    expect(screen.getByRole("alert").textContent).toBe(
      "This folder is not empty.",
    );
    expect(button("Yes, begin").disabled).toBe(false);
  });
});

it("makes a folder name of any name", () => {
  expect(folderOf("Töpfe & Co. ")).toBe("topfe-co");
  expect(folderOf("陶器")).toBe("new-app");
});
