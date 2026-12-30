// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { show, wait } from "../../parts/harness.tsx";
import { TicketPage } from "../tickets/ticket/TicketPage.tsx";
import { run, world } from "../tickets/ticket/testing.ts";

beforeEach(() => start("/tickets/GA-1?tab=overview"));

it("shows no command on the overview of a ticket", async () => {
  const built = world();
  built.server.runs = [run("j1", { doing: "Runs npm ci" })];
  show(
    <SessionContext value={built.session}>
      <TicketPage />
    </SessionContext>,
    person(["owner"]),
  );
  await wait();
  await wait();
  screen.getByText(/Running a command/);
  expect(document.body.textContent).not.toContain("npm ci");
});
