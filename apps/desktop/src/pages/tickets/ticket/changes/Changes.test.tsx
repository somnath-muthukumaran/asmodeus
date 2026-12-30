// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { person, start } from "../../../../app/testserver.ts";
import { SessionContext } from "../../../../lib/session.ts";
import { show, wait } from "../../../../parts/harness.tsx";
import { TicketPage } from "../TicketPage.tsx";
import { world as made, task } from "../testing.ts";
import { changed, example, job, nothingSaid, patch, point } from "./example.ts";

const me = person(["owner"]);
const alone = person(["owner"], { alone: true });
const viewer = person(["qa"], { id: "p9" });

let world = made();

beforeEach(() => {
  localStorage.clear();
  world = made();
  world.server.changes = example();
  world.server.file = (query) => ({
    file: changed(query.get("path") ?? ""),
    ...(!query.get("since") && { patch }),
  });
});

async function open(who = me, more = "") {
  start(`/tickets/GA-1?tab=changes${more}`);
  show(
    <SessionContext value={world.session}>
      <TicketPage />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
}

/** Turns technical details on, as a person does from the tab. */
async function code(who = me) {
  await open(who);
  await press("Show the code");
}

const press = async (name: RegExp | string) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const keys = async (text: string) => {
  await userEvent.keyboard(text);
  await wait();
};
const list = () => screen.getByRole("navigation", { name: "Changed files" });
const entry = (name: RegExp) => within(list()).getByRole("button", { name });
const text = () => document.body.textContent ?? "";
const opened = () => screen.getByRole("article").getAttribute("aria-label");

/** Everything that is read or pointed at. */
const everything = () =>
  [
    text(),
    ...[...document.querySelectorAll("[title], [aria-label]")].map(
      (e) => `${e.getAttribute("title")} ${e.getAttribute("aria-label")}`,
    ),
  ].join("\n");

const names = /service|0042|api\.gen|refunds\/|\.ts|\.sql|\.sh|amount >|0f9a/;

describe("the summary", () => {
  it("has the words of the Reviewer, the findings and what each task did", async () => {
    await open();
    screen.getByRole("heading", {
      name: "Support can refund part of a payment.",
    });
    expect(text()).toContain("Written by the Reviewer · ");
    expect(text()).toContain("The code has changed since.");
    screen.getByRole("heading", { name: "2 things to look at" });
    screen.getByText("Must fix");
    screen.getByText("Worth checking");
    screen.getByText("The form asks for the amount.");
    expect(text()).toContain("Backend 1 · Done");
    expect(text()).toContain("Frontend 2 · Still writing · checkpoint 2");
    // One heading for each repository, when there are several.
    screen.getByRole("heading", { name: "orchard" });
    screen.getByRole("heading", { name: "Repository" });
    expect(screen.getByRole("tab", { name: /^Changes/ }).textContent).toBe(
      "Changes 3",
    );
  });

  it("shows no file name and no code without technical details", async () => {
    await open();
    expect(everything()).not.toMatch(names);
    expect(
      screen.queryByRole("navigation", { name: "Changed files" }),
    ).toBeNull();
    screen.getByText(/Two refunds in a file could both pass some code/);
    screen.getByText("The table in a file is new.");
    await userEvent.keyboard("jv");
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("shows the files by repository and task with them", async () => {
    await code();
    expect(
      within(list())
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toHaveLength(4);
    expect(list().textContent).toContain("GA-1-BE.T1");
    expect(list().textContent).toContain("orchard");
    expect(entry(/0042/).textContent).toContain("+2 −1");
    expect(entry(/0042/).textContent).toContain("Added");
    within(entry(/0042/)).getByRole("img", { name: "Protected" });
    expect(entry(/service/).textContent).toContain("1 finding");
    expect(text()).toContain("3 files+6−3");
    expect(text()).toContain("0 of 3 viewed");
  });

  it("shows the changes of one task", async () => {
    await open();
    await press("Whole ticket");
    await press(/^Frontend 2/);
    screen.getByText("The form asks for the amount.");
    expect(screen.queryByText("The table in a file is new.")).toBeNull();
    await press("Show the code");
    expect(within(list()).getAllByRole("button")).toHaveLength(2);
    expect(text()).toContain("1 file+2−1");
  });
});

describe("one file", () => {
  it("is read only when opened, and keeps HTML as text", async () => {
    await code();
    expect(world.server.asked.join()).not.toContain("changes/file");
    await userEvent.click(entry(/service/));
    await wait();
    expect(world.server.asked.join()).toContain(
      "checkpoint=j1-c1&path=src%2Frefunds%2Fservice.ts",
    );
    screen.getByText("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img[src=x]")).toBeNull();
    screen.getByText("16 unchanged lines not shown");
    screen.getByText("left ⟨U+202E⟩ right");
    // The finding stands under its line, with the way to see it.
    screen.getByText("How to see it: Run src/refunds/twice.sh");
  });

  it("is laid out in one column or side by side, and remembers it", async () => {
    await code();
    await userEvent.click(entry(/service/));
    await wait();
    const columns = () => screen.getAllByRole("columnheader").length;
    expect(columns()).toBe(4);
    await userEvent.click(screen.getByRole("radio", { name: "Split" }));
    expect(columns()).toBe(6);
    await userEvent.click(entry(/0042/));
    await wait();
    expect(columns()).toBe(6);
    expect(localStorage.getItem("asmodeus.changes.split")).toBe("true");
  });

  it("shows only what changed since the checkpoint before", async () => {
    await code();
    await userEvent.click(entry(/service/));
    await wait();
    // Only one checkpoint: nothing to compare with.
    expect(screen.queryByRole("radio", { name: /^Since/ })).toBeNull();
    await userEvent.click(entry(/api\.gen/));
    await wait();
    await press("Show it anyway");
    await userEvent.click(
      screen.getByRole("radio", { name: "Since checkpoint 1" }),
    );
    await wait();
    expect(world.server.asked.at(-1)).toContain(
      "checkpoint=j2-c2&path=web%2Fapi.gen.ts&since=j2-c1",
    );
    screen.getByText("Nothing to show since checkpoint 1");
  });

  it("folds a generated file and reads it only when asked", async () => {
    await code();
    await userEvent.click(entry(/api\.gen/));
    await wait();
    screen.getByText("Generated file");
    expect(world.server.asked.join()).not.toContain("changes/file");
    await press("Show it anyway");
    screen.getByRole("region", { name: "Lines of web/api.gen.ts" });
  });

  it("says who must approve a protected file, and alone no role", async () => {
    await code();
    await userEvent.click(entry(/0042/));
    await wait();
    screen.getByText("Protected · needs a yes from Lead or Admin");
  });

  it("names no role when working alone", async () => {
    await open(alone);
    screen.getByText("Protected · needs your yes");
    expect(text()).not.toContain("Lead or Admin");
  });

  it("opens from a finding", async () => {
    await code();
    await press("service.ts:2");
    expect(opened()).toBe("src/refunds/service.ts");
  });

  it("opens from a link that names it, and only once", async () => {
    await open(me, "&file=src%2Frefunds%2Fservice.ts");
    await press("Show the code");
    expect(opened()).toBe("src/refunds/service.ts");
    await userEvent.click(screen.getByRole("tab", { name: /Checks/ }));
    await wait();
    expect(location.search).toBe("?tab=checks");
  });

  it("shows the summary when a link names a file that is not there", async () => {
    await open(me, "&file=gone.ts");
    await press("Show the code");
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("says that it did not load", async () => {
    world.server.file = () => {
      throw new Error("no");
    };
    await code();
    await userEvent.click(entry(/service/));
    await wait();
    screen.getByText("The server does not answer.");
    screen.getByRole("button", { name: "Try again" });
  });
});

describe("the keyboard", () => {
  it("goes through the files with J and K and marks with V", async () => {
    await code();
    await keys("j");
    expect(opened()).toBe("db/migrations/0042_refunds.sql");
    await keys("j");
    expect(opened()).toBe("src/refunds/service.ts");
    await keys("k");
    expect(opened()).toBe("db/migrations/0042_refunds.sql");
    // Marked, and on to the next one that is not.
    await keys("v");
    expect(opened()).toBe("src/refunds/service.ts");
    expect(entry(/0042/).textContent).toContain("Viewed");
    expect(text()).toContain("1 of 3 viewed");
    await keys("kk");
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("does nothing while a person types", async () => {
    await code();
    const field = document.body.appendChild(document.createElement("textarea"));
    fireEvent.keyDown(field, { key: "j" });
    await wait();
    expect(screen.queryByRole("article")).toBeNull();
    field.remove();
  });

  it("reaches and opens a file with Tab and Enter", async () => {
    await code();
    entry(/service/).focus();
    await keys("{Enter}");
    expect(opened()).toBe("src/refunds/service.ts");
  });
});

describe("files viewed", () => {
  it("are kept, and count as new after the file has changed", async () => {
    await code();
    await userEvent.click(entry(/service/));
    await wait();
    await press("Mark as viewed");
    expect(localStorage.getItem("asmodeus.viewed.p1.t1")).toContain("j1-c1");
    const [first] = world.server.changes.jobs;
    first?.checkpoints.push(
      point("j1", 2, [changed("src/refunds/service.ts")]),
    );
    world.changed("job");
    await wait(150);
    expect(entry(/service/).textContent).not.toContain("Viewed");
    expect(text()).toContain("0 of 2 viewed");
  });
});

describe("the states", () => {
  const said: [string, string][] = [
    ["writing", "Not ready to try yet"],
    ["ready", "Waits for a yes"],
    ["accepted", "Accepted"],
    ["changes_asked", "Changes requested"],
    ["conflict", "Merge conflict"],
  ];
  for (const [state, title] of said) {
    it(`says ${state}`, async () => {
      world.server.changes.state = state as "ready";
      world.server.tasks = [task(1, { state: "done" }), task(2)];
      await open();
      screen.getByText(title, { selector: "strong" });
      if (state === "writing") screen.getByText("1 of 2 tasks are done.");
      // No card, so no way to one, and nothing that does nothing.
      expect(screen.queryByRole("button", { name: /Inbox|Accept/ })).toBeNull();
    });
  }

  it("leads to the open card", async () => {
    world.server.changes.state = "ready";
    world.server.changes.decisionId = "c1";
    await open();
    screen.getByText("Ready for you to try");
    await press("Open in Inbox");
    expect(location.pathname + location.search).toBe("/inbox?item=t1");
  });

  it("has no code yet", async () => {
    world.server.changes = {
      state: "none",
      findings: [],
      jobs: [],
      protected: [],
      ...nothingSaid,
    };
    await open();
    screen.getByText("No changes yet");
  });

  it("shows the last checkpoint of a computer that is not reachable", async () => {
    world.server.changes.jobs = [
      job("j1", [changed("a.ts")], { notReachable: true }),
    ];
    await open();
    screen.getByText("Computer not reachable");
    expect(text()).toContain("from the last checkpoint, saved ");
    const before = world.server.asked.length;
    await press("Try again");
    expect(world.server.asked.length).toBeGreaterThan(before);
  });

  it("loads, and says when it did not", async () => {
    const api = world.session.api;
    const request = api.request.bind(api);
    let fail: () => void = () => {};
    api.request = ((path: string, options: never) =>
      path.endsWith("/changes")
        ? new Promise((_, no) => {
            fail = () => no(new Error("no"));
          })
        : request(path, options)) as typeof api.request;
    await open();
    screen.getByText("Loading…");
    fail();
    await wait();
    screen.getByText("The server does not answer.");
  });

  it("keeps what was loaded without a connection", async () => {
    world = made("offline");
    world.server.changes = example();
    await open();
    screen.getByText("No connection");
    screen.getByText("The form asks for the amount.");
  });

  it("is the same to read for who may only view", async () => {
    await open(viewer);
    screen.getByText("View only");
    await press("Show the code");
    expect(
      screen.queryByRole("button", { name: /Accept|Dismiss|Comment|fix/ }),
    ).toBeNull();
    await userEvent.click(entry(/service/));
    await wait();
    screen.getByRole("region", { name: "Lines of src/refunds/service.ts" });
  });
});

describe("a large change", () => {
  const limit = 2000;

  it(`opens 3,000 lines and 60 files within ${limit} ms each`, async () => {
    const files = Array.from({ length: 70 }, (_, i) =>
      changed(`src/big/file${i}.ts`, { added: i ? 2 : 3000, deleted: 0 }),
    );
    world.server.changes = {
      state: "ready",
      findings: [],
      jobs: [job("j1", files)],
      protected: [],
      ...nothingSaid,
    };
    world.server.file = () => ({
      file: files[0],
      patch: `@@ -0,0 +1,3000 @@\n${Array.from({ length: 3000 }, (_, i) => `+const line${i} = ${i};`).join("\n")}`,
    });
    await open();
    // From the press that shows the list to the list, and on to the lines.
    let from = performance.now();
    await press("Show the code");
    expect(within(list()).getAllByRole("button")).toHaveLength(71);
    expect(performance.now() - from).toBeLessThan(limit);
    from = performance.now();
    fireEvent.click(entry(/file0\.ts/));
    await wait(0);
    screen.getByText("const line0 = 0;");
    expect(performance.now() - from).toBeLessThan(limit);
    expect(screen.queryByText("const line2999 = 2999;")).toBeNull();
    await press("Show 400 more lines");
    screen.getByText("const line799 = 799;");
  }, 20_000);
});
