// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../../app/api.ts";
import { person, start } from "../../../../app/testserver.ts";
import { SessionContext } from "../../../../lib/session.ts";
import { show, wait } from "../../../../parts/harness.tsx";
import { TicketPage } from "../TicketPage.tsx";
import { world as made } from "../testing.ts";
import { check, example } from "./example.ts";
import { pictureType } from "./Picture.tsx";

const me = person(["owner"]);
const alone = person(["owner"], { alone: true });

let world = made();
const drawImage = vi.fn();

const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
/** A file as the server would send it. jsdom cannot read the bytes itself. */
function file(bytes: number[]) {
  const blob = new Blob([new Uint8Array(bytes)]);
  const head = () => ({
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  });
  return Object.assign(blob, { slice: head }) as unknown as Blob;
}

beforeEach(() => {
  localStorage.clear();
  world = made();
  world.server.checks = example();
  world.server.picture = file(png);
  vi.stubGlobal("createImageBitmap", async () => ({ width: 40, height: 20 }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
  } as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(who = me, technical = false) {
  start("/tickets/GA-1?tab=checks");
  if (technical) {
    localStorage.setItem("asmodeus.prefs.p1", '{"technical":true}');
  }
  show(
    <SessionContext value={world.session}>
      <TicketPage />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
}

const press = async (name: RegExp | string) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const list = () => screen.getByRole("list", { name: "Checks" });
const rows = () =>
  within(list())
    .getAllByRole("button", { name: /^Proof of/ })
    .map((b) => b.textContent);
const row = (number: string) =>
  within(list())
    .getByRole("button", { name: `Proof of ${number}` })
    .closest("li") as HTMLElement;
const text = () => document.body.textContent ?? "";
const sent = () =>
  world.server.sent.map(({ path, body }) => {
    const { commandId, ...rest } = body as Record<string, unknown>;
    return [path, rest];
  });
const commits = [{ repositoryId: "repo1", commit: "0f9a1b2c3d" }];

describe("the list", () => {
  it("shows number, text, source, test, evidence and status", async () => {
    await open();
    expect(rows()).toEqual(["AC1", "AC2", "AC3", "AC4", "AC5"]);
    const first = row("AC1").textContent;
    for (const words of [
      "Jar 1 is sealed",
      "From the requirements: point 1",
      "It has a test",
      "The tests ran",
      "Passed",
    ]) {
      expect(first).toContain(words);
    }
    expect(row("AC2").textContent).toContain("Failing");
    expect(row("AC3").textContent).toContain("Written");
    expect(row("AC4").textContent).toContain("Status: Not written yet");
    expect(row("AC1").textContent).toContain("Test: It has a test");
    expect(row("AC1").textContent).toContain("Evidence: The tests ran");
    const head = list().querySelector("li[aria-hidden]");
    expect(head?.textContent).toBe("#CriterionTestEvidenceStatus");
    expect(row("AC4").textContent).toContain("A person has to smell it.");
    expect(row("AC5").textContent).toContain("Passed by hand");
    expect(row("AC5").textContent).toContain("Tried by a person");
  });

  it("says that written tests wait while there is no code", async () => {
    world.server.checks.commits = [];
    await open();
    expect(row("AC3").textContent).toContain("Written · waits for code");
  });

  it("says that the tests run again", async () => {
    world.server.checks.running = true;
    world.server.checks.mayRunAgain = false;
    await open();
    for (const number of ["AC1", "AC2", "AC3"]) {
      expect(row(number).textContent).toContain("Running again");
    }
    expect(row("AC5").textContent).toContain("Passed by hand");
    await press("Proof of AC1");
    screen.getByText("The tests run now.");
    const again = screen.getByRole("button", { name: "Run again" });
    expect(again.getAttribute("aria-disabled")).toBe("true");
  });

  it("opens the point that a check comes from", async () => {
    const api = world.session.api;
    const request = api.request.bind(api);
    api.request = ((path: string, options: never) =>
      path === "/documents/d2"
        ? Promise.resolve({
            points: [
              { number: 1, text: "Jars close tightly" },
              { number: 2, text: "Lids <i>match</i>" },
            ],
          })
        : request(path, options)) as typeof api.request;
    await open();
    await press("From the requirements: point 2");
    const dialog = screen.getByRole("dialog", { name: "Requirements · v2" });
    const here = within(dialog)
      .getAllByRole("listitem")
      .filter((li) => li.getAttribute("aria-current"));
    expect(here.map((li) => li.textContent)).toEqual(["2Lids <i>match</i>"]);
  });
});

describe("the sum and the filters", () => {
  it("counts what passed and what has which status", async () => {
    await open();
    screen.getByRole("heading", { name: "2 of 5 checks passed, 1 failing" });
    for (const words of [
      "Passed 1",
      "Passed by hand 1",
      "Failing 1",
      "Written 1",
      "Not written 1",
    ]) {
      screen.getByText(words, { selector: "li" });
    }
  });

  it("filters all, failing and not run, each with its count", async () => {
    await open();
    screen.getByRole("radio", { name: "All 5" });
    await userEvent.click(screen.getByRole("radio", { name: "Failing 1" }));
    expect(rows()).toEqual(["AC2"]);
    await userEvent.click(screen.getByRole("radio", { name: "Not run 2" }));
    expect(rows()).toEqual(["AC3", "AC4"]);
  });

  it("has words for each empty one", async () => {
    world.server.checks.checks = [check(1, "passed")];
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Failing 0" }));
    screen.getByText("Nothing is failing");
    await userEvent.click(screen.getByRole("radio", { name: "Not run 0" }));
    screen.getByText("Everything has run");
  });

  it("says when there are no checks yet", async () => {
    world.server.checks.checks = [];
    await open();
    screen.getByText("No checks yet");
    screen.getByText("The checks are written when work begins.");
  });
});

describe("the proof", () => {
  it("shows the newest with log and pictures, who and when, then older", async () => {
    await open(me, true);
    expect(row("AC1").textContent).toContain("tests/jars/seal.spec.ts");
    expect(row("AC1").textContent).toContain("Test log");
    await press("Proof of AC1");
    const proof = row("AC1").textContent ?? "";
    expect(proof).toContain("The tests · ");
    expect(proof).toContain("All passed in seal.spec.ts");
    // Text stays text, and what turns it around is written out.
    screen.getByText("<script>alert(1)</script> 3 jars ⟨U+202E⟩sealed");
    expect(document.querySelector("script")).toBeNull();
    expect(proof.indexOf("Earlier")).toBeLessThan(proof.indexOf("An agent"));
    expect(world.server.asked).toContain("/tickets/t1/checks/pictures/j1.1");
    screen.getByRole("img", { name: "shots/jar.png" });
    expect(drawImage).toHaveBeenCalled();
    await press("Open larger: shots/jar.png");
    within(screen.getByRole("dialog", { name: "shots/jar.png" })).getByRole(
      "img",
    );
  });

  it("shows no file name, log or commit without technical details", async () => {
    await open();
    await press("Proof of AC1");
    screen.getByText("All passed in a file");
    screen.getByText("a file did not run.");
    screen.getByRole("img", { name: "Picture 1 of AC1" });
    const all = [
      text(),
      ...[...document.querySelectorAll("[aria-label], [title]")].map(
        (e) => `${e.getAttribute("aria-label")} ${e.getAttribute("title")}`,
      ),
    ].join("\n");
    expect(all).not.toMatch(/spec\.ts|\.png|tests\/|alert\(|0f9a/);
  });

  it("keeps the words of a person as they are, as text", async () => {
    await open();
    await press("Proof of AC5");
    screen.getByText("I opened <b>three</b> jars.");
    expect(row("AC5").textContent).toContain("You, by hand");
  });

  it("draws only PNG, JPEG and WebP", async () => {
    const of = (bytes: number[]) => pictureType(new Uint8Array(bytes));
    expect(of(png)).toBe("image/png");
    expect(of([0xff, 0xd8, 0xff, 0xe0])).toBe("image/jpeg");
    expect(of([...Buffer.from("RIFF....WEBPVP8 ")])).toBe("image/webp");
    expect(of([...Buffer.from("<svg onload=x>")])).toBeUndefined();
    world.server.picture = file([...Buffer.from("<svg onload=x>")]);
    await open();
    await press("Proof of AC1");
    screen.getByText("Picture 1 of AC1: This file is not a picture.");
    expect(screen.queryByRole("img", { name: /Picture/ })).toBeNull();
  });
});

describe("running again", () => {
  it("says what it does, and names the code", async () => {
    await open();
    await press("Proof of AC2");
    expect(text()).toContain(
      "Run again runs the tests of the whole ticket. It costs nothing, and an open Try and accept waits meanwhile.",
    );
    await press("Run again");
    expect(sent()).toEqual([
      ["/commands/run-checks", { ticketId: "t1", commits }],
    ]);
  });

  it("says why it cannot, in place of the button", async () => {
    world.server.checks.mayRunAgain = false;
    world.server.checks.whyNotAgain = "This ticket is in main or closed.";
    await open();
    await press("Proof of AC2");
    screen.getByText("This ticket is in main or closed.");
    expect(screen.queryByRole("button", { name: "Run again" })).toBeNull();
  });

  it("says that the code has changed, and loads again", async () => {
    await open();
    await press("Proof of AC2");
    world.server.no = new ApiError("out_of_date", "The code has changed.");
    const before = world.server.asked.length;
    await press("Run again");
    screen.getByText(
      "The code has changed since you looked. Look at it again.",
    );
    expect(world.server.asked.length).toBeGreaterThan(before);
  });
});

describe("checking by hand", () => {
  const note = () => screen.getByRole("textbox", { name: "What did you see?" });

  it("needs a note and sends it with the code, keyboard only", async () => {
    await open();
    screen.getByRole("button", { name: "Proof of AC4" }).focus();
    await userEvent.keyboard("{Enter}");
    screen.getByRole("button", { name: "Check it by hand" }).focus();
    await userEvent.keyboard("{Enter}");
    await wait();
    expect(document.activeElement).toBe(note());
    const yes = screen.getByRole("button", { name: "It works" });
    expect(yes).toHaveProperty("disabled", true);
    await userEvent.keyboard("It smells sour.");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await wait();
    expect(sent()).toEqual([
      [
        "/commands/check-by-hand",
        { checkId: "c4", note: "It smells sour.", commits },
      ],
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the note when the code changed, and then sends the new code", async () => {
    await open();
    await press("Proof of AC4");
    await press("Check it by hand");
    await userEvent.type(note(), "Sour");
    const newer = [{ repositoryId: "repo1", commit: "bbbb" }];
    world.server.no = new ApiError("out_of_date", "The code has changed.");
    world.server.checks = { ...example(), commits: newer };
    await press("It works");
    await wait(150);
    screen.getByText(/The code has changed since you looked/);
    expect(note()).toHaveProperty("value", "Sour");
    await press("It works");
    expect(sent().map(([, body]) => body)).toMatchObject([
      { commits },
      { commits: newer },
    ]);
  });

  it("takes a new version once, and is refused for a later one", async () => {
    await open();
    await press("Proof of AC4");
    await press("Check it by hand");
    await userEvent.type(note(), "Sour");
    const version = (commit: string) => [{ repositoryId: "repo1", commit }];
    const refuse = () => {
      world.server.no = new ApiError("out_of_date", "The code has changed.");
    };
    const become = async (commit: string) => {
      world.server.checks = { ...example(), commits: version(commit) };
      world.changed("ticket");
      await wait(150);
    };
    await become("bbbb");
    refuse();
    await press("It works");
    screen.getByRole("alert");
    // Changed again after the message: the person has not tried this one.
    await become("cccc");
    refuse();
    await press("It works");
    screen.getByText(/The code has changed since you looked/);
    await press("It works");
    expect(sent().map(([, body]) => body)).toMatchObject([
      { commits },
      { commits: version("bbbb") },
      { commits: version("cccc") },
    ]);
  });

  it("sends the code that was there when the person began to write", async () => {
    await open();
    await press("Proof of AC4");
    await press("Check it by hand");
    world.server.checks = {
      ...example(),
      commits: [{ repositoryId: "repo1", commit: "bbbb" }],
    };
    world.changed("ticket");
    await wait(150);
    await userEvent.type(note(), "Sour");
    await press("It works");
    expect(sent()[0]?.[1]).toMatchObject({ commits });
  });

  it("is taken back", async () => {
    await open();
    await press("Proof of AC5");
    await press("Take it back");
    expect(sent()).toEqual([["/commands/take-back", { checkId: "c5" }]]);
  });

  /** The server does what was asked. */
  const does = () => {
    world.server.after = ({ path, body }) => {
      const { checkId } = body as { checkId: string };
      const next = structuredClone(world.server.checks);
      const found = next.checks.find((one) => one.check.id === checkId);
      if (found) {
        found.check.state = path.endsWith("take-back")
          ? "written"
          : "passed_by_hand";
      }
      world.server.checks = next;
    };
  };
  const byHand = async (number: string) => {
    await press(`Proof of ${number}`);
    await press("Check it by hand");
    await userEvent.type(note(), "Fine");
    await press("It works");
    await wait(50);
  };
  const focused = () => document.activeElement as HTMLElement;

  it("leaves the focus on the button that took its place", async () => {
    does();
    await open();
    await byHand("AC4");
    expect(focused().textContent).toBe("Take it back");
    expect(row("AC4").contains(focused())).toBe(true);
    await userEvent.keyboard("{Enter}");
    await wait(50);
    expect(focused().textContent).toBe("Check it by hand");
    expect(row("AC4").contains(focused())).toBe(true);
  });

  it("moves the focus to the row in its place, then to the filter", async () => {
    does();
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Not run 2" }));
    await byHand("AC3");
    expect(focused().getAttribute("aria-label")).toBe("Proof of AC4");
    await byHand("AC4");
    expect(focused().getAttribute("role")).toBe("radio");
    expect(focused().textContent).toBe("Not run 0");
  });

  it("says why not, or who may, and alone no role", async () => {
    world.server.checks.mayCheckByHand = false;
    await open();
    await press("Proof of AC5");
    screen.getByText(
      "Only the owner of the ticket, Lead and QA can check it by hand.",
    );
    expect(
      screen.queryByRole("button", { name: /by hand|Take it back/ }),
    ).toBeNull();
  });

  it("shows the reason of the server, and names no role alone", async () => {
    world.server.checks.mayCheckByHand = false;
    await open(alone);
    await press("Proof of AC4");
    screen.getByText("Only the owner of the ticket can check it by hand.");
    world.server.checks = {
      ...world.server.checks,
      whyNotByHand: "There is no code to try yet.",
    };
    world.changed("check");
    await wait(150);
    screen.getByText("There is no code to try yet.");
  });
});

describe("the states of the page", () => {
  it("loads again on changes, and the focus stays", async () => {
    await open();
    const toggle = screen.getByRole("button", { name: "Proof of AC2" });
    await userEvent.click(toggle);
    for (const kind of ["ticket", "check", "job"] as const) {
      const before = world.server.asked.length;
      world.changed(kind);
      await wait(150);
      expect(world.server.asked.slice(before)).toContain("/tickets/t1/checks");
    }
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("says that it did not load", async () => {
    const api = world.session.api;
    const request = api.request.bind(api);
    let fail: () => void = () => {};
    api.request = ((path: string, options: never) =>
      path.endsWith("/checks")
        ? new Promise((_, no) => {
            fail = () => no(new Error("no"));
          })
        : request(path, options)) as typeof api.request;
    await open();
    screen.getByText("Loading…");
    fail();
    await wait();
    screen.getByText("The server does not answer.");
    screen.getByRole("button", { name: "Try again" });
  });

  it("keeps what was loaded without a connection", async () => {
    world = made("offline");
    world.server.checks = example();
    await open();
    screen.getByText("No connection");
    expect(rows()).toHaveLength(5);
  });

  it("is only read by who may only view", async () => {
    Object.assign(world.server.checks, {
      mayRunAgain: false,
      mayCheckByHand: false,
      whyNotAgain: "You can only view this ticket.",
    });
    await open(person(["qa"], { id: "p9" }));
    screen.getByText("View only");
    await press("Proof of AC2");
    screen.getByText("You can only view this ticket.");
    expect(
      screen.queryByRole("button", { name: /Run again|by hand|Take it/ }),
    ).toBeNull();
  });
});
