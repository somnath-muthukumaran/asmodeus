// @vitest-environment jsdom
import type { Idea } from "@asmodeus/contracts";
import { fireEvent, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../../app/api.ts";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { show, wait } from "../../../parts/harness.tsx";
import { idea as inBuild, made, type Sent } from "../../tickets/testing.ts";
import { Ideas } from "../Ideas.tsx";

const product = person(["product"]);
const developer = person(["developer"]);
const alone = person(["owner"], { alone: true });

let world = made();
let refuses: ApiError | undefined;
/** What was written, and what the server was asked about money. */
let sent: Sent[] = [];
let priced: string[] = [];

const idea = (n: number, part: Partial<Idea> = {}): Idea => ({
  ...inBuild(n),
  ...part,
});
const draft = () =>
  idea(4, {
    state: "draft",
    title: "Store credit",
    problem: "Refunds take days.",
    ownerId: "p1",
    revision: 3,
  });

function prepare() {
  const { api } = world.session;
  const read = api.request;
  const request = async (path: string, init: Partial<Sent> = {}) => {
    const { method = "GET", body = {} } = init;
    if (path === "/idea-progress") return { ideas: [], preparing: [] };
    if (path.startsWith("/costs/estimate")) {
      priced.push(path);
      return { range: { low: 1, high: 3 }, from: "app", spent: 0, reserved: 0 };
    }
    if (method === "GET" || path.startsWith("/attachments/f-"))
      return read(path, init as never);
    if (refuses) throw refuses;
    sent.push({ method, path, body });
    if (path === "/attachments/link") {
      const one = {
        id: "f-link",
        kind: "link",
        name: String(body.link),
        forAgent: true,
      };
      world.server.files.push(one as never);
      return one;
    }
    return { ...idea(7), ...body, effect: "done" };
  };
  Object.assign(api, { request });
}

beforeEach(() => {
  start("/ideas");
  localStorage.clear();
  world = made();
  world.server.apps = [
    { id: "a1", name: "Green Apples", key: "GA", strategy: "production" },
  ];
  world.server.ideas = [
    idea(1, { title: "Bulk refunds", goal: "Fewer support requests" }),
  ];
  refuses = undefined;
  sent = [];
  priced = [];
});

async function open(who = product) {
  prepare();
  const view = show(
    <SessionContext value={world.session}>
      <Ideas />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const press = async (name: string | RegExp) => {
  await userEvent.click(button(name));
  await wait();
};
const field = (name: string | RegExp) =>
  screen.getByRole<HTMLInputElement>("textbox", { name });
const fill = (name: string | RegExp, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const form = (name = "New idea") => screen.getByRole("dialog", { name });
const shut = () => expect(screen.queryByRole("dialog")).toBeNull();
const confirm = async (name: string) => {
  await userEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name }),
  );
  await wait();
};
const begin = async (who = product) => {
  await open(who);
  await press(/^(New idea|Suggest an idea)$/);
};
const write = () => {
  fill("Title", "Store credit");
  fill("The problem", "Refunds take days.");
};

describe("a new idea", () => {
  it("opens with the title in focus, and gives the focus back", async () => {
    await begin();
    form();
    expect(document.activeElement).toBe(field("Title"));
    expect(location.search).toBe("?new");
    screen.getByText(/Only you can see it, and nothing runs/);
    await userEvent.keyboard("{Escape}");
    await wait();
    shut();
    expect(location.search).toBe("");
    expect(document.activeElement).toBe(button("New idea"));
  });

  it("is sent to discovery with all that was written", async () => {
    await begin();
    write();
    fill(/^Who it is for/, "Support");
    await userEvent.click(screen.getByRole("radio", { name: "Now" }));
    await press("Fewer support requests");
    await press("Send to discovery");
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/ideas",
        body: expect.objectContaining({
          appId: "a1",
          title: "Store credit",
          problem: "Refunds take days.",
          whoFor: "Support",
          horizon: "now",
          goal: "Fewer support requests",
          begin: true,
        }),
      },
    ]);
    shut();
    screen.getByText("IDEA-7 is in Discovery. The agent starts reading.");
    expect(localStorage.getItem("asmodeus.draft.p1.idea/new")).toBeNull();
  });

  it("needs a title to be saved, and a problem to be sent", async () => {
    await begin();
    await press("Save draft");
    screen.getByText("Give the idea a title.");
    expect(document.activeElement).toBe(field("Title"));
    fill("Title", "Store credit");
    await press("Send to discovery");
    screen.getByText("Describe the problem before sending it on.");
    expect(document.activeElement).toBe(field("The problem"));
    expect(sent).toEqual([]);
    await press("Save draft");
    expect(sent[0]?.body).toMatchObject({
      title: "Store credit",
      begin: false,
    });
    screen.getByText("IDEA-7 is saved as a draft. Only you can see it.");
  });

  it("says what sending usually costs, to those who may see money", async () => {
    await begin(person(["owner"]));
    expect(form().textContent).toContain(
      "Sending starts the Shaper on this idea and its files. Usually $1 to $3.",
    );
    expect(priced).toEqual(["/costs/estimate?firstStepIn=a1"]);
  });

  it("names one like it, and opens it", async () => {
    await begin();
    fill("Title", "Refunds in bulk");
    screen.getByText("Looks like IDEA-1 · Bulk refunds");
    await press("Open it");
    expect(location.pathname).toBe("/ideas/IDEA-1");
  });

  it("says why it was refused, and keeps what was written", async () => {
    await begin();
    write();
    refuses = new ApiError("invalid", "This app is archived.");
    await press("Send to discovery");
    expect(screen.getByRole("alert").textContent).toBe("This app is archived.");
    expect(field("Title").value).toBe("Store credit");
  });
});

describe("what was not sent", () => {
  it("is kept and offered again", async () => {
    await begin();
    write();
    await press("Close");
    screen.getByText("Your draft is kept. New idea opens it again.");
    expect(sent).toEqual([]);
    await press("New idea");
    screen.getByText("You wrote this earlier and did not send it.");
    expect(field("Title").value).toBe("Store credit");
    await press("Start again");
    expect(field("Title").value).toBe("");
  });

  it("is thrown away only after a question", async () => {
    await begin();
    write();
    await press("Discard");
    await confirm("Discard");
    shut();
    await press("New idea");
    expect(field("Title").value).toBe("");
  });

  it("goes into a chat with Talk it through", async () => {
    await begin();
    write();
    await press("Talk it through");
    expect(location.pathname).toBe("/");
    expect(localStorage.getItem("asmodeus.draft.p1.home")).toContain(
      "Store credit\\n\\nRefunds take days.",
    );
  });
});

describe("files", () => {
  it("go with the idea, and one can be kept from the agent", async () => {
    await begin();
    write();
    await userEvent.upload(
      form().querySelector("input[type=file]") as HTMLInputElement,
      new File(["x"], "sketch.png", { type: "image/png" }),
    );
    await wait();
    screen.getByText("sketch.png");
    fill("Link", "example.test/thread");
    await press("Add link");
    await press("Send to discovery");
    expect(sent.at(-1)?.body.attachmentIds).toEqual(["f-sketch.png", "f-link"]);
  });

  it("hold the sending up while they are on their way", async () => {
    world.server.uploadHangs = true;
    await begin();
    write();
    await userEvent.upload(
      form().querySelector("input[type=file]") as HTMLInputElement,
      new File(["x"], "sketch.png", { type: "image/png" }),
    );
    await wait();
    screen.getByText("Waiting for files to finish uploading");
    expect(button("Send to discovery").disabled).toBe(true);
  });
});

describe("a saved draft", () => {
  beforeEach(() => {
    world.server.ideas = [draft()];
  });
  const openDraft = async (who = product) => {
    await open(who);
    await press(/Store credit/);
  };

  it("opens to go on writing, and is sent with its changes", async () => {
    await openDraft();
    form("Store credit");
    fill("The problem", "Refunds take a week.");
    await press("Send to discovery");
    expect(sent.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "PATCH /ideas/i4",
      "POST /commands/send-idea",
    ]);
    expect(sent[0]?.body).toMatchObject({
      revision: 3,
      problem: "Refunds take a week.",
    });
    expect(sent[1]?.body).toMatchObject({ ideaId: "i4" });
  });

  it("is deleted only after a question", async () => {
    await openDraft();
    await press("Delete draft");
    expect(sent).toEqual([]);
    await confirm("Delete draft");
    expect(sent).toEqual([{ method: "DELETE", path: "/ideas/i4", body: {} }]);
    shut();
  });
});

describe("without the right to start", () => {
  it("the same form sends a suggestion to who decides", async () => {
    await begin(developer);
    form("Suggest an idea");
    expect(form("Suggest an idea").textContent).toContain(
      "Nothing runs until it is accepted.",
    );
    expect(priced).toEqual([]);
    write();
    await press("Send as a suggestion");
    expect(sent[0]?.body).toMatchObject({ begin: true });
    screen.getByText(/^IDEA-7 is sent to .+\. You get an update in Inbox\.$/);
  });
});

it("hides the owner when working alone", async () => {
  await begin(alone);
  expect(screen.queryByText("Owner")).toBeNull();
});

it("asks for the app only when all are open and there is more than one", async () => {
  world.server.apps.push({
    id: "a2",
    name: "Blue Boats",
    key: "BB",
    strategy: "mvp",
  });
  await begin();
  await userEvent.click(screen.getByRole("radio", { name: "Blue Boats" }));
  write();
  await press("Save draft");
  expect(sent[0]?.body).toMatchObject({ appId: "a2" });
});
