// @vitest-environment jsdom
import type { Opening } from "@asmodeus/contracts";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import {
  canKeepKeys,
  forgetTestKey,
  keepTestKey,
  lendTestKeys,
  openAddress,
  testKeys,
} from "../../shell/index.ts";
import { server } from "../decision/testing.ts";
import { show } from "../harness.tsx";
import { OpenIt, onThisComputer } from "./OpenIt.tsx";

vi.mock("../../shell/index.ts", () => ({
  openAddress: vi.fn(async () => {}),
  canKeepKeys: vi.fn(() => false),
  lendTestKeys: vi.fn(async () => {}),
  testKeys: vi.fn(async () => []),
  keepTestKey: vi.fn(async () => {}),
  forgetTestKey: vi.fn(async () => {}),
}));

let made = server();
/** What the server answers about the opening, and how it was asked. */
let now: Opening | ApiError;
let calls: string[] = [];
/** Paths and bodies of what was sent, without the plain questions. */
let sent: unknown[] = [];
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
  sent = [];
  vi.mocked(canKeepKeys).mockReturnValue(false);
  vi.mocked(testKeys).mockResolvedValue([]);
  made.session.api.request = (async (
    path: string,
    init?: { method?: string; body?: unknown },
  ) => {
    if (path === "/tickets/t1") return { appId: "shop" };
    calls.push(init?.method ?? "GET");
    if (init?.body) sent.push([path, init.body]);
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
      elsewhere: ["Stock"],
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
    const away =
      "Stock could not run on this computer, so its test environment answers. What you do here may reach it.";
    expect(text()).toContain(away);
    expect(unreal).toHaveBeenCalledWith([
      "Not real here: PAYMENT_KEY has no value on this computer.",
      described,
      away,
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

  it("asks for no key where none can be kept", async () => {
    is("open", { address: "http://localhost:3101", missing: ["PAY_KEY"] });
    await open();
    await press("Open it");
    expect(screen.queryByRole("button", { name: /test key/ })).toBeNull();
  });

  it("says that an agent's code can see a test key, keeps it, and opens again", async () => {
    vi.mocked(canKeepKeys).mockReturnValue(true);
    is("open", {
      address: "http://localhost:3101",
      missing: ["STRIPE_SECRET_KEY", "OTHER"],
    });
    await open();
    await press("Open it");
    // The runner has the keys before the app starts.
    expect(lendTestKeys).toHaveBeenCalledWith("shop");
    await press("Add a test key for STRIPE_SECRET_KEY");
    expect(text()).toContain("Code that an agent wrote can see this key");
    const key = screen.getByLabelText<HTMLInputElement>("Test key");
    expect(key.type).toBe("password");
    expect(
      screen.getByLabelText<HTMLInputElement>("Address of the service").value,
    ).toBe("api.stripe.com");
    fireEvent.change(key, { target: { value: "sk_live_x" } });
    vi.mocked(keepTestKey).mockRejectedValueOnce("This looks like a live key.");
    await press("Keep it and open again");
    expect(screen.getByRole("alert").textContent).toBe(
      "This looks like a live key.",
    );
    expect(calls).toEqual(["POST"]);

    fireEvent.change(key, { target: { value: "sk_test_x" } });
    vi.mocked(testKeys).mockResolvedValue([
      { name: "STRIPE_SECRET_KEY", host: "api.stripe.com" },
    ]);
    is("open", { address: "http://localhost:3101", missing: ["OTHER"] });
    await press("Keep it and open again");
    expect(keepTestKey).toHaveBeenLastCalledWith(
      "shop",
      "STRIPE_SECRET_KEY",
      "sk_test_x",
      "api.stripe.com",
    );
    expect(calls).toEqual(["POST", "POST"]);
    expect(screen.queryByLabelText("Test key")).toBeNull();
    expect(text()).toContain(
      "STRIPE_SECRET_KEY has a test key, only for api.stripe.com",
    );
    // The server never hears of it.
    expect(JSON.stringify(sent)).toBe("[]");

    await press("Remove the test key for STRIPE_SECRET_KEY");
    expect(forgetTestKey).toHaveBeenCalledWith("shop", "STRIPE_SECRET_KEY");
    expect(calls).toHaveLength(3);
  });

  it("opens also when the key store cannot be used", async () => {
    vi.mocked(canKeepKeys).mockReturnValue(true);
    vi.mocked(lendTestKeys).mockRejectedValueOnce("The key store is closed.");
    is("open", { address: "http://localhost:3101" });
    await open();
    await press("Open it");
    screen.getByRole("button", { name: "Open in the browser" });
    expect(screen.getByRole("alert").textContent).toBe(
      "The key store is closed.",
    );
  });

  it("shows the emails as text, and says that nobody got them", async () => {
    is("open", {
      address: "http://localhost:3101",
      emails: [
        {
          id: "1",
          at: "2026-12-31T10:00:00Z",
          from: "shop@example.test",
          sentTo: ["ada@example.com"],
          subject: "<b>Hello</b>",
          text: "<img src=x onerror=alert(1)>",
        },
      ],
    });
    await open();
    await press("Open it");
    expect(text()).toContain("Nobody got them.");
    expect(text()).toContain("<b>Hello</b> · for ada@example.com");
    expect(text()).toContain("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img")).toBeNull();
    // More may come at any moment.
    await after(2000);
    expect(calls).toEqual(["POST", "GET"]);
  });

  it("plays a message of the payment service and says how it was taken", async () => {
    const messages = {
      path: "/webhooks/stripe",
      samples: [{ key: "paid", name: "A payment went through" }],
    };
    is("open", { address: "http://localhost:3101", messages });
    await open();
    await press("Open it");
    fireEvent.change(screen.getByLabelText("Where the app takes them"), {
      target: { value: "/api/paid" },
    });
    await press("A payment went through");
    expect(sent).toEqual([
      ["/tickets/t1/open/message", { sample: "paid", path: "/api/paid" }],
    ]);
    is("open", {
      address: "http://localhost:3101",
      messages: { ...messages, last: { sample: "paid", code: 404 } },
    });
    await after(2000);
    expect(text()).toContain(
      "The app did not take “A payment went through”. It answered with 404.",
    );
    is("open", {
      address: "http://localhost:3101",
      messages: { ...messages, last: { sample: "paid", code: 200 } },
    });
    await after(2000);
    expect(text()).toContain("The app took “A payment went through”.");
  });
});
