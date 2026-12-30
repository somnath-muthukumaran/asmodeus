// @vitest-environment jsdom
import type { Opening } from "@asmodeus/contracts";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { openAddress } from "../../shell/index.ts";
import { server } from "../decision/testing.ts";
import { show } from "../harness.tsx";
import { OpenIt, onThisComputer } from "./OpenIt.tsx";

vi.mock("../../shell/index.ts", () => ({
  openAddress: vi.fn(async () => {}),
}));

let made = server();
/** What the server answers about the opening, and how it was asked. */
let now: Opening | ApiError;
let calls: string[] = [];
const is = (state: Opening["state"], more: Partial<Opening> = {}) => {
  now = { state, missing: [], ...more };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(openAddress).mockClear();
  start("/inbox");
  made = server();
  calls = [];
  is("starting", { doing: "Installing" });
  made.session.api.request = (async (_: string, init?: { method?: string }) => {
    calls.push(init?.method ?? "GET");
    if (now instanceof ApiError) throw now;
    return now;
  }) as typeof made.session.api.request;
});
afterEach(() => {
  vi.useRealTimers();
});

const after = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await after();
};
const proof = vi.fn();
const unreal = vi.fn();

async function open() {
  const view = show(
    <SessionContext value={made.session}>
      <OpenIt ticketId="t1" number="GA-1" onProof={proof} onNotReal={unreal} />
    </SessionContext>,
  );
  await after();
  return view;
}
const text = () => document.body.textContent ?? "";

describe("Open it", () => {
  it("asks nothing and opens nothing until it is pressed", async () => {
    await open();
    await after(20_000);
    expect(calls).toEqual([]);
    expect(openAddress).not.toHaveBeenCalled();
  });

  it("says what happens while it starts and asks about every second", async () => {
    await open();
    await press("Open it");
    expect(calls).toEqual(["POST"]);
    expect(text()).toContain("Installing");
    expect(
      screen.getByText("Installing").closest("[aria-live=polite]"),
    ).not.toBeNull();
    await after(1000);
    expect(calls).toEqual(["POST", "GET"]);
  });

  it("shows the address, and opens it only on a press", async () => {
    is("open", {
      address: "http://localhost:3101/start",
      missing: ["PAYMENT_KEY"],
      standIns: ["Billing"],
    });
    await open();
    await press("Open it");
    expect(text()).toContain("localhost:3101/start · with GA-1 in it");
    expect(text()).toContain(
      "Not real here: PAYMENT_KEY has no value on this computer.",
    );
    expect(text()).toContain("same network may reach the app");
    const described =
      "Not real here: Billing could not run on this computer, so its description answers.";
    expect(text()).toContain(described);
    expect(unreal).toHaveBeenCalledWith([
      "Not real here: PAYMENT_KEY has no value on this computer.",
      described,
    ]);
    expect(openAddress).not.toHaveBeenCalled();
    await press("Open in the browser");
    expect(openAddress).toHaveBeenCalledWith("http://localhost:3101/start");
    // Then it is asked less often.
    await after(9000);
    expect(calls).toEqual(["POST"]);
    await after(1000);
    expect(calls).toEqual(["POST", "GET"]);
  });

  it("refuses an address that is not on this computer", async () => {
    for (const bad of [
      "http://evil.test:80",
      "http://localhost.evil.test:80",
      "http://localhost:80@evil.test",
      "file:///etc/passwd",
      "javascript:alert(1)",
    ]) {
      expect(onThisComputer(bad), bad).toBe(false);
    }
    expect(onThisComputer("https://127.0.0.1:8443/a")).toBe(true);
    is("open", { address: "http://evil.test:3000" });
    await open();
    await press("Open it");
    screen.getByText(/not on this computer/);
    expect(
      screen.queryByRole("button", { name: "Open in the browser" }),
    ).toBeNull();
  });

  it("ends the app on close and offers it again", async () => {
    is("open", { address: "http://localhost:3101" });
    await open();
    await press("Open it");
    await press("Close and decide");
    expect(calls).toEqual(["POST", "DELETE"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    screen.getByRole("button", { name: "Open it again" });
    await after(30_000);
    expect(calls).toHaveLength(2);
  });

  it("ends the app when the page is left", async () => {
    is("open", { address: "http://localhost:3101" });
    const view = await open();
    await press("Open it");
    view.unmount();
    expect(calls).toEqual(["POST", "DELETE"]);
  });

  it("shows what a command printed, as text", async () => {
    is("ran", { lines: ["<img src=x onerror=alert(1)>", "done"] });
    await open();
    await press("Open it");
    expect(text()).toContain("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img")).toBeNull();
  });

  it("says when the tests are all there is", async () => {
    is("tests_only");
    await open();
    await press("Open it");
    screen.getByText(/nothing to open here/);
    await press("Open the proof");
    expect(proof).toHaveBeenCalled();
  });

  it("says why it failed and tries again", async () => {
    is("failed", { reason: "The build broke.", lines: ["exit 1"] });
    await open();
    await press("Open it");
    expect(screen.getByRole("alert").textContent).toContain("The build broke.");
    screen.getByText("What it printed");
    await press("Try again");
    expect(calls).toEqual(["POST", "POST"]);
  });

  it("says what the server refused", async () => {
    now = new ApiError("wrong_step", "There is no code to try yet.");
    await open();
    await press("Open it");
    expect(screen.getByRole("alert").textContent).toBe(
      "There is no code to try yet.",
    );
  });

  it("says that the code has changed", async () => {
    is("open", { address: "http://localhost:3101", outOfDate: true });
    await open();
    await press("Open it");
    screen.getByText("The code has changed since this was opened.");
    await press("Open it again");
    expect(calls).toEqual(["POST", "POST"]);
  });

  it("cannot start without a connection", async () => {
    made = server("offline");
    await open();
    expect(
      screen.getByRole("button", { name: "Open it" }).hasAttribute("disabled"),
    ).toBe(true);
  });
});
