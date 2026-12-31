// @vitest-environment jsdom
import type { Me } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { frame, run, show, wait } from "../../../parts/harness.tsx";
import { Knowledge } from "../../knowledge/Knowledge.tsx";
import { Home } from "../Home.tsx";
import { made } from "../testing.ts";

const owner = person(["owner"]);
const nothing = {
  joined: false,
  tools: [] as string[],
  begun: false,
  approved: false,
  others: 0,
  decided: false,
};
let world: ReturnType<typeof made>;
const facts = (part: Partial<typeof nothing>) => {
  world.server.answers["/first-steps"] = { ...nothing, ...part };
};

beforeEach(() => {
  start("/");
  world = made();
  facts({});
});

async function open(me: Me = owner) {
  const view = show(
    <SessionContext value={world.session}>
      <Home />
    </SessionContext>,
    me,
  );
  await wait();
  return view;
}
const box = () => screen.queryByRole("region", { name: "Your first steps" });
const steps = () => within(box() as HTMLElement);
const press = async (name: string) => {
  await userEvent.click(steps().getByRole("button", { name }));
  await wait();
};

describe("the first steps", () => {
  it("of a new organisation lead to where they are done", async () => {
    await open();
    expect(steps().getByRole("status").textContent).toBe("0 of 4 done");
    expect(steps().queryByRole("button", { name: "Open Inbox" })).toBeNull();
    await press("Write it");
    expect(document.activeElement?.tagName).toBe("TEXTAREA");
    await press("Invite");
    expect(frame.address).toBe("/setup");
    expect(
      JSON.parse(localStorage.getItem("asmodeus.prefs.p1") ?? "{}").setup,
    ).toBe(4);
  });

  it("tick themselves when something is done elsewhere", async () => {
    await open();
    facts({ tools: ["codex"], begun: true, others: 2 });
    await run(() => void world.happened("idea"));
    await wait(200);
    expect(steps().getByRole("status").textContent).toBe("3 of 4 done");
    steps().getByText("Codex on this computer");
    steps().getByText("2 more people in your team");
    await press("Open Inbox");
    expect(frame.address).toBe("/inbox");
    facts({ tools: ["codex"], begun: true, others: 2, approved: true });
    await run(() => void world.happened("decision"));
    await wait(200);
    expect(box()).toBeNull();
  });

  it("of somebody who joined are others", async () => {
    facts({ joined: true, tools: ["claude"] });
    const developer = person(["developer"]);
    world.server.apps = [];
    const view = await open(developer);
    expect(steps().getByRole("status").textContent).toBe("1 of 3 done");
    expect(steps().queryByText("Invite your team")).toBeNull();
    view.unmount();
    // Reading it ticks the step, however the person came there.
    show(
      <SessionContext value={world.session}>
        <Knowledge />
      </SessionContext>,
      developer,
    );
    await wait();
    screen.getByText("No pages yet");
    document.body.innerHTML = "";
    await open(developer);
    expect(steps().getByRole("status").textContent).toBe("2 of 3 done");
  });

  it("can be hidden, and say nothing without an answer", async () => {
    const view = await open();
    await press("Hide");
    expect(box()).toBeNull();
    view.unmount();
    localStorage.clear();
    delete world.server.answers["/first-steps"];
    await open();
    expect(box()).toBeNull();
  });
});

it("leads from an empty page to Home", async () => {
  world.server.apps = [];
  show(
    <SessionContext value={world.session}>
      <Knowledge />
    </SessionContext>,
    owner,
  );
  await wait();
  screen.getByText("No pages yet");
  await userEvent.click(screen.getByRole("button", { name: "Go to Home" }));
  await wait();
  expect(frame.address).toBe("/?new");
});
