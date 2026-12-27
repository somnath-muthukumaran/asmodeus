// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Frame } from "../../app/Frame.tsx";
import { secret, server, start } from "../../app/testserver.ts";
import { wait } from "../../parts/harness.tsx";

vi.mock("../../app/content.tsx", async () => ({
  content: { "/": (await import("./Home.tsx")).Home },
}));

describe("Home inside the frame", () => {
  it("counts like the menu, and New focuses the box", async () => {
    start("/help");
    server.counts = { decisions: 4, agents: 0, decisionsByApp: {} };
    render(<Frame url="http://127.0.0.1:1" secret={secret} />);
    await wait();
    await userEvent.click(screen.getByRole("button", { name: /^New/ }));
    await wait();
    const entry = screen.getByRole("link", { name: /Inbox/ });
    expect(entry.textContent).toContain("4");
    screen.getByRole("button", { name: "4 decisions wait in Inbox" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "What do you want to build, change or know?",
    );
  });
});
