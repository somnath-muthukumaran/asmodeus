// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../../app/api.ts";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { frame, run, show, wait } from "../../../parts/harness.tsx";
import { Tickets } from "../Tickets.tsx";
import { made, release, ticket } from "../testing.ts";

const lead = person(["lead"]);
const developer = person(["developer"]);

let world = made();

beforeEach(() => {
  start("/tickets");
  world = made();
  world.server.apps = [
    { id: "a1", name: "Green Apples", key: "GA", strategy: "mvp" },
  ];
  world.server.tickets = [ticket(3, { title: "Refunds" })];
});

async function open(who = lead) {
  show(
    <SessionContext value={world.session}>
      <Tickets />
    </SessionContext>,
    who,
  );
  await wait();
}

const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => userEvent.click(button(name));
// The page behind the dialog takes no pointer, which is what is tested here.
const outside = () =>
  userEvent.setup({ pointerEventsCheck: 0 }).click(document.body);
const dialog = () => screen.getByRole("dialog", { name: "New ticket" });
const shut = () =>
  expect(screen.queryByRole("dialog", { name: "New ticket" })).toBeNull();
const titleField = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Title" });
const textField = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "What happens, and what should happen",
  });
const radio = (name: string) => screen.getByRole("radio", { name });
const fill = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
const created = () => world.server.sent.filter((s) => s.path === "/tickets");
const asked = () =>
  world.server.sent.filter((s) => s.path === "/tickets/origin");
const create = async () => {
  await press("Create ticket");
  await wait();
};
const begin = async (who = lead) => {
  await open(who);
  await press("New ticket");
  await wait();
};
const choose = async (label: "files" | "screenshots", ...files: File[]) => {
  await userEvent.upload(screen.getByLabelText(`Choose ${label}`), files);
  await wait();
};
const png = (name = "shot.png") => new File(["x"], name, { type: "image/png" });

describe("opening and closing", () => {
  it("opens from the button, with the title in focus, and gives it back", async () => {
    await begin(developer);
    within(dialog()).getByText(
      "For a bug or a small change that is already clear. It starts in Ready for plan.",
    );
    expect(document.activeElement).toBe(titleField());
    expect(location.search).toBe("?new");
    await userEvent.keyboard("{Escape}");
    await wait();
    shut();
    expect(location.search).toBe("");
    expect(document.activeElement).toBe(button("New ticket"));
  });

  it("opens from the address, and keeps the rest of it", async () => {
    history.replaceState(null, "", "/tickets?layout=board&new");
    await open();
    dialog();
    await press("Cancel");
    await wait();
    shut();
    expect(location.search).toBe("?layout=board");
    expect(document.activeElement).toBe(button("New ticket"));
  });

  it.each([
    ["Cancel", () => press("Cancel")],
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["a click outside", () => outside()],
  ])("asks before %s throws away what was written", async (_, leave) => {
    await begin();
    fill(textField(), "Half a thought");
    await leave();
    const question = screen.getByRole("alertdialog", {
      name: "Close without saving?",
    });
    within(question).getByText(
      "The ticket is not created, and what you wrote is lost.",
    );
    await userEvent.click(
      within(question).getByRole("button", { name: "Close without saving" }),
    );
    await wait();
    shut();
    expect(document.activeElement).toBe(button("New ticket"));
    expect(created()).toHaveLength(0);
  });

  it("closes at once on a click outside without text", async () => {
    await begin();
    await outside();
    await wait();
    shut();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("creating", () => {
  it("asks for a title", async () => {
    await begin();
    textField().focus();
    await create();
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter a title. It says in a few words what is wrong or what should change.",
    );
    expect(document.activeElement).toBe(titleField());
    expect(titleField().getAttribute("aria-invalid")).toBe("true");
    expect(created()).toHaveLength(0);
  });

  it("sends a bug with how bad it is, and shows it in the list", async () => {
    await begin();
    expect(radio("Bug").getAttribute("aria-checked")).toBe("true");
    expect(
      radio("Bad, but there is a way around").getAttribute("aria-checked"),
    ).toBe("true");
    expect(titleField().placeholder).toBe(
      "For example: Refund email shows the wrong currency",
    );
    expect(textField().placeholder).toBe("Steps, links or error text");
    expect(screen.queryByRole("radiogroup", { name: "App" })).toBeNull();
    fill(titleField(), " Wrong currency ");
    fill(textField(), "Shows USD, should show EUR");
    await userEvent.click(radio("Stops people from working"));
    await create();
    expect(created()).toHaveLength(1);
    expect(created()[0]).toMatchObject({ method: "POST" });
    const { commandId, ...body } = created()[0]?.body ?? {};
    expect(commandId).toEqual(expect.any(String));
    expect(body).toEqual({
      appId: "a1",
      title: "Wrong currency",
      kind: "bug",
      path: "quick_fix",
      note: {
        text: "Shows USD, should show EUR",
        where: "Not named. See the text.",
        howToCheck:
          "Do what the text describes. It should then do what it says.",
      },
      howBad: "stops_people",
      begin: true,
    });
    screen.getByText("GA-7 created. An agent starts at once.");
    shut();
    await run(() => world.happened("ticket"));
    screen.getByText("Wrong currency");
  });

  it("sends a small change without how bad, and the title as its text", async () => {
    await begin(developer);
    await userEvent.click(radio("Small change"));
    expect(
      screen.queryByRole("radiogroup", { name: "How bad is it?" }),
    ).toBeNull();
    // By the keyboard alone.
    await userEvent.type(titleField(), "New label{Enter}");
    await wait();
    expect(created()[0]?.body).toMatchObject({
      kind: "small_change",
      note: { text: "New label" },
    });
    expect(created()[0]?.body).not.toHaveProperty("howBad");
    screen.getByText(
      "GA-7 created. Whoever decides about new bugs and small changes has a card.",
    );
  });

  it("asks for the app when all are open and there is more than one", async () => {
    world.server.apps.push({
      id: "a2",
      name: "Blue Boats",
      key: "BB",
      strategy: "mvp",
    });
    await begin();
    await userEvent.click(radio("Blue Boats"));
    fill(titleField(), "Anchor");
    await create();
    expect(created()[0]?.body).toMatchObject({ appId: "a2" });
  });

  it("takes the app that is open in the sidebar", async () => {
    world.server.apps.push({
      id: "a2",
      name: "Blue Boats",
      key: "BB",
      strategy: "mvp",
    });
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a2" }));
    await begin();
    expect(screen.queryByRole("radiogroup", { name: "App" })).toBeNull();
    fill(titleField(), "Anchor");
    await create();
    expect(created()[0]?.body).toMatchObject({ appId: "a2" });
  });

  it("offers the releases that still take tickets", async () => {
    world.server.releases = [
      release(1),
      release(2, { state: "released" }),
      release(3, { state: "cancelled" }),
      release(4, { state: "ready_to_release" }),
      release(5, { appId: "a2" }),
      release(6, { state: "merging" }),
    ];
    await begin();
    const group = screen.getByRole("radiogroup", {
      name: "Release (optional)",
    });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((one) => one.closest("label")?.textContent),
    ).toEqual(["Decide later", "Release 1", "Release 6"]);
    expect(radio("Decide later").getAttribute("aria-checked")).toBe("true");
    await userEvent.click(radio("Release 1"));
    fill(titleField(), "Anchor");
    await create();
    expect(created()[0]?.body).toMatchObject({ releaseId: "r1" });
  });

  it("leaves out the release for who may not plan releases", async () => {
    world.server.releases = [release(1)];
    await begin(developer);
    expect(
      screen.queryByRole("radiogroup", { name: "Release (optional)" }),
    ).toBeNull();
  });

  it("shows a refusal as it is, and keeps the text", async () => {
    world.server.no = new ApiError(
      "invalid",
      "Name the repository it changes.",
    );
    await begin();
    fill(titleField(), "Anchor");
    fill(textField(), "It drags");
    await create();
    expect(screen.getByRole("alert").textContent).toBe(
      "Name the repository it changes.",
    );
    expect(titleField().value).toBe("Anchor");
    expect(textField().value).toBe("It drags");
    await create();
    shut();
    expect(created()).toHaveLength(2);
  });

  it("is busy while sending, and a second press does nothing", async () => {
    let answer = () => {};
    world.server.hold = new Promise((done) => {
      answer = done;
    });
    await begin();
    fill(titleField(), "Anchor");
    await create();
    expect(button("Create ticket").getAttribute("aria-busy")).toBe("true");
    await create();
    await userEvent.type(titleField(), "{Enter}");
    expect(created()).toHaveLength(1);
    await run(answer);
    await wait();
    shut();
  });

  it("waits in the outbox without a connection", async () => {
    let answer = () => {};
    world = made("reconnecting" as never);
    world.server.hold = new Promise((done) => {
      answer = done;
    });
    await begin();
    fill(titleField(), "Anchor");
    await create();
    screen.getByText(
      "No connection. This is sent as soon as the connection is back.",
    );
    expect(button("Add a file").disabled).toBe(true);
    expect(world.session.outbox.size()).toBe(1);
    // Closing does not ask: it is written down.
    await press("Cancel");
    await wait();
    shut();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    screen.getByText("This is sent as soon as the connection is back.");
    await run(answer);
    await wait();
    expect(world.session.outbox.size()).toBe(0);
  });
});

describe("files", () => {
  it("keeps several for the person, and sends what stayed", async () => {
    await begin();
    screen.getByText("Up to 25 MB each");
    await choose("screenshots", png());
    await choose("files", new File(["a"], "log.txt"), png("two.png"));
    expect(
      screen.getByLabelText("Choose screenshots").getAttribute("accept"),
    ).toBe("image/*");
    await press("Remove two.png");
    await wait();
    expect(world.server.sent.at(-1)).toMatchObject({
      method: "DELETE",
      path: "/attachments/f-two.png",
    });
    fill(titleField(), "Anchor");
    await create();
    expect(created()[0]?.body).toMatchObject({
      attachmentIds: ["f-shot.png", "f-log.txt"],
    });
  });

  it("leaves out what the person keeps elsewhere", async () => {
    world.server.files = [
      { id: "old", kind: "file", name: "old.txt", forAgent: true } as never,
    ];
    await begin();
    expect(screen.queryByText("old.txt")).toBeNull();
  });

  it("says plainly that one is too large", async () => {
    await begin();
    const big = new File(["x"], "big.mov");
    Object.defineProperty(big, "size", { value: 25 * 1024 * 1024 + 1 });
    await choose("files", big);
    expect(screen.getByRole("alert").textContent).toBe(
      "This file is larger than 25 MB. Attach a smaller one, or a link to it.",
    );
    fill(titleField(), "Anchor");
    await create();
    expect(created()[0]?.body).not.toHaveProperty("attachmentIds");
  });

  it("shows progress, can stop it, and does not create meanwhile", async () => {
    world.server.uploadHangs = true;
    await begin();
    await choose("files", png());
    screen.getByRole("progressbar", { name: "Uploading…" });
    expect(button("Create ticket").disabled).toBe(true);
    await press("Stop shot.png");
    expect(screen.queryByText("shot.png")).toBeNull();
    expect(button("Create ticket").disabled).toBe(false);
  });

  it("asks before closing with only files, and takes them back", async () => {
    await begin();
    await choose("files", png());
    await press("Cancel");
    await press("Close without saving");
    await wait();
    shut();
    expect(world.server.files).toEqual([]);
  });
});

describe("an idea instead", () => {
  const home = () =>
    JSON.parse(localStorage.getItem("asmodeus.draft.p1.home") ?? "null");

  it("goes to Home with title, text and files in its box", async () => {
    localStorage.setItem(
      "asmodeus.draft.p1.home",
      JSON.stringify({ text: "From before", way: {} }),
    );
    await begin();
    fill(titleField(), "Store credit");
    fill(textField(), "Who gets it, and when?");
    await choose("files", png());
    await press("Needs decisions first? Start an idea");
    expect(location.pathname).toBe("/");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(home()).toEqual({
      text: "From before\n\nStore credit\n\nWho gets it, and when?",
      way: {},
      files: ["f-shot.png"],
    });
  });

  it("leaves no draft when nothing was written", async () => {
    await begin();
    await press("Needs decisions first? Start an idea");
    expect(location.pathname).toBe("/");
    expect(home()).toBeNull();
    await run(() => frame.go("/tickets", true));
  });
});

describe("a bug found after the merge", () => {
  const found = {
    ticketId: "t3",
    number: "GA-3",
    title: "Refunds",
    names: ["mail.go", "the currency check"],
  };
  const line =
    "This may come from GA-3 Refunds. It changed mail.go and the currency check.";

  beforeEach(() => {
    world.server.origin = found;
  });

  it("is asked for once, and counts only after a yes", async () => {
    await begin();
    fill(titleField(), "Wrong");
    fill(titleField(), "Wrong currency");
    await screen.findByText(line);
    expect(asked().map((one) => one.body)).toEqual([
      { appId: "a1", text: "Wrong currency" },
    ]);
    await press("Yes, it does");
    screen.getByText("Comes from GA-3 Refunds");
    await press("Undo");
    screen.getByText(line);
    await press("Yes, it does");
    await create();
    expect(created()[0]?.body).toMatchObject({ cameFromId: "t3" });
  });

  it("sends nothing without a yes", async () => {
    await begin();
    fill(titleField(), "Wrong currency");
    await screen.findByText(line);
    await create();
    expect(created()[0]?.body).not.toHaveProperty("cameFromId");
  });

  it("goes away after a no", async () => {
    await begin();
    fill(textField(), "Wrong currency");
    await screen.findByText(line);
    await press("No");
    expect(screen.queryByText(line)).toBeNull();
    fill(titleField(), "Still wrong");
    await waitFor(() => expect(asked()).toHaveLength(2));
    await wait();
    expect(screen.queryByText(line)).toBeNull();
  });

  it("is not asked for a small change", async () => {
    await begin();
    await userEvent.click(radio("Small change"));
    fill(titleField(), "Wrong currency");
    // Longer than the pause before the question.
    await wait(700);
    expect(asked()).toHaveLength(0);
  });

  it("says nothing when the question fails", async () => {
    world.server.originFails = true;
    await begin();
    fill(titleField(), "Wrong currency");
    await waitFor(() => expect(asked()).toHaveLength(1));
    await wait();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/come/i)).toBeNull();
  });
});

describe("the first work of an app", () => {
  it("is asked for before the ticket is made", async () => {
    world.server.firstWork = { needed: true, work: [], tools: [] };
    await begin();
    fill(titleField(), "Fix the total");
    await create();
    await press("Not now");
    await wait();
    expect(created()).toEqual([]);
    expect(titleField().value).toBe("Fix the total");
  });
});
