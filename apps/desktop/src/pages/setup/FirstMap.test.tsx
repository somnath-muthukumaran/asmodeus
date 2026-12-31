// @vitest-environment jsdom
import type {
  AppShort,
  CodeMap,
  CodeReading,
  Me,
  Message,
} from "@asmodeus/contracts";
import { fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { frame, show, wait } from "../../parts/harness.tsx";
import { FirstMap } from "./FirstMap.tsx";

const owner = person(["owner"]);
const map: CodeMap = {
  parts: [{ name: "Shop", about: "Sells pots.", place: "apps/shop" }],
  areas: [{ name: "Orders", about: "Buying and sending." }],
  screens: [
    { id: "M1", name: "Pots" },
    { id: "M2", name: "One [pot](javascript:alert(1))", under: "M1" },
  ],
  found: { repositories: 1, files: 1200, parts: 1, screens: 2, areas: 1 },
};
const question = (text: string) => ({ text, answers: ["Order", "Purchase"] });

let now: CodeReading;
let messages: Message[];
let sent: { path: string; body: unknown }[];
let no: ApiError | undefined;
let hear: () => void;

const message = (part: Partial<Message>): Message => ({
  id: "m1",
  createdAt: "2026-12-31T10:00:00Z",
  updatedAt: "2026-12-31T10:00:00Z",
  revision: 1,
  chatId: "c1",
  text: "",
  ...part,
});
const mine = (part: Partial<Message>) =>
  message({ personId: "p1", step: "done", ...part });

beforeEach(() => {
  start("/first-map?app=a1");
  now = {
    needed: false,
    work: {
      size: "standard",
      provider: "codex",
      model: "gpt-6-luna",
      priceKnown: true,
    },
    readPrice: { low: 0.4, high: 0.9 },
  };
  messages = [];
  sent = [];
  no = undefined;
});

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    if (method === "GET") {
      if (path === "/apps") return [{ id: "a1", name: "Pottery" } as AppShort];
      if (path === "/apps/a1/map") return now;
      if (path === "/chats/c1/messages") return messages;
      throw new ApiError("not_found", path);
    }
    sent.push({ path, body });
    if (no) throw no;
    if (path.endsWith("/read")) now = { ...now, chatId: "c1" };
    if (path.endsWith("/stop")) now = { needed: false };
    return {};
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
    listen: (tell) => {
      hear = tell;
      return () => {};
    },
    last: new Map(),
  };
  show(
    <SessionContext value={session}>
      <FirstMap />
    </SessionContext>,
    who,
  );
  await wait();
}
const text = () => document.body.textContent ?? "";
const button = (name: string | RegExp) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const press = async (name: string | RegExp) => {
  await userEvent.click(button(name));
  await wait();
};
/** Something has changed at the server. */
const changed = async () => {
  hear();
  await new Promise((done) => setTimeout(done, 120));
  await wait();
};

describe("before the reading", () => {
  it("says time, price and tool, and reads nothing by itself", async () => {
    await open();
    expect(text()).toContain("1 to 10 minutes and costs up to $0.90.");
    expect(text()).toContain("Codex · GPT-6-luna reads it.");
    expect(sent).toEqual([]);
    messages = [mine({ step: "waiting" })];
    await press("Read this code");
    expect(sent[0]?.path).toBe("/apps/a1/map/read");
    screen.getByRole("heading", { name: "Reading Pottery" });
  });

  it("does not make up a price", async () => {
    now = { ...now, readPrice: undefined } as unknown as CodeReading;
    await open();
    expect(text()).toContain("1 to 10 minutes.");
    expect(text()).not.toContain("$");
  });

  it("says when the price is not known", async () => {
    if (now.work) now.work.priceKnown = false;
    await open();
    expect(text()).toContain("10 minutes. The price is not known.");
  });

  it("leads to Setup without a tool", async () => {
    now = {
      needed: false,
      waits: "No coding tool is ready. Check them in Setup first.",
    };
    await open();
    expect(screen.queryByRole("button", { name: "Read this code" })).toBeNull();
    await press("Open Setup");
    expect(frame.address).toBe("/setup");
  });

  it("shows only who can do it to others, and waits without a connection", async () => {
    await open(person(["developer"]));
    expect(text()).toContain("can let agents read the code for a map.");
    document.body.innerHTML = "";
    await open(owner, false);
    expect(button("Read this code").disabled).toBe(true);
  });
});

describe("while the code is read", () => {
  it("shows what was found, and saves nothing when it is cancelled", async () => {
    now = { ...now, chatId: "c1" };
    messages = [
      mine({ step: "mapping", readSoFar: { repositories: 2, files: 1200 } }),
    ];
    await open();
    expect(text()).toContain("2 repositories · 1,200 files");
    expect(screen.getAllByLabelText("Done")).toHaveLength(1);
    messages = [
      mine({
        step: "mapping",
        readSoFar: { repositories: 2, files: 1200, parts: 11, agreements: 1 },
      }),
    ];
    await changed();
    expect(text()).toContain("11 parts");
    expect(text()).toContain("1 agreement");
    await press("Cancel");
    expect(text()).toContain("Stop reading the code?");
    expect(sent).toEqual([]);
    await press("Stop reading");
    expect(sent.map((one) => one.path)).toEqual(["/messages/m1/stop"]);
    button("Read this code");
  });

  it("says why it failed and tries again", async () => {
    now = { ...now, chatId: "c1" };
    messages = [mine({ step: "failed", noAnswerBecause: "It took too long." })];
    await open();
    expect(text()).toContain("It took too long.");
    await press("Try again");
    expect(sent[0]?.path).toBe("/messages/m1/again");
  });
});

describe("the map", () => {
  beforeEach(() => {
    now = { ...now, chatId: "c1" };
    messages = [
      mine({ readSoFar: map.found }),
      message({
        id: "m2",
        text: "I read the code and drew a first map.",
        map,
        questions: [question("One?"), question("Two?"), question("Three?")],
      }),
    ];
  });

  it("asks three questions one after the other, then for the yes", async () => {
    await open();
    expect(text()).toContain("One?");
    expect(text()).not.toContain("Two?");
    expect(screen.queryByRole("button", { name: "Save this map" })).toBeNull();
    await press("Order");
    await userEvent.type(
      screen.getByLabelText("Another answer: Two?"),
      "Both{Enter}",
    );
    await wait();
    await userEvent.click(
      screen.getAllByRole("button", { name: "Skip" })[2] as Element,
    );
    await wait();
    expect(text()).toContain("Buying and sending.");
    expect(text()).toContain("Under Pots");
    // Words of an agent never become a link that does something.
    expect(document.querySelector("a")).toBeNull();
    now = { needed: false, map: undefined } as unknown as CodeReading;
    await press("Save this map");
    expect(sent).toEqual([
      {
        path: "/apps/a1/map",
        body: {
          messageId: "m2",
          answers: [
            { question: "One?", answer: "Order" },
            { question: "Two?", answer: "Both" },
          ],
        },
      },
    ]);
    expect(text()).toContain("The first map of Pottery is saved.");
  });

  it("is changed in words, and says so when it could not be saved", async () => {
    messages = messages.map(({ questions: _, ...one }) => one);
    await open();
    no = new ApiError("out_of_date", "There is a newer message.");
    await press("Save this map");
    expect(screen.getByRole("alert").textContent).toBe(
      "There is a newer message.",
    );
    no = undefined;
    await press("Change something");
    fireEvent.change(screen.getByLabelText("What is wrong or missing?"), {
      target: { value: " Call it Sales " },
    });
    messages = [
      ...messages,
      mine({ id: "m3", step: "mapping", text: "Call it Sales" }),
    ];
    await press("Send");
    expect(sent.at(-1)).toMatchObject({
      path: "/chats/c1/messages",
      body: { text: "Call it Sales" },
    });
    expect(text()).toContain("The agent changes the map");
    expect(screen.queryByRole("button", { name: "Save this map" })).toBeNull();
  });

  it("is shown later, and can be read again", async () => {
    now = {
      ...now,
      map: {
        parts: map.parts,
        areas: map.areas,
        answers: [{ question: "One?", answer: "Order" }],
        personId: "p1",
        at: "2026-12-31T10:00:00Z",
      },
    };
    delete now.chatId;
    await open();
    screen.getByRole("heading", { name: "The map of Pottery" });
    expect(text()).toContain("Order");
    button("Read the code again");
  });
});
vi.mock("../../parts/first-work/FirstWork.tsx", () => ({
  useFirstWork: () => ({ ready: async () => true, dialog: null }),
}));
