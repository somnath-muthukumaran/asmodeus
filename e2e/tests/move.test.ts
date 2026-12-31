// An organisation moves from a computer to a team server and back, with the real
// programs. The test stands for the desktop app: it starts them anew.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunList } from "@asmodeus/contracts";
import type { Page } from "playwright/test";
import { expect, test } from "../fixtures.ts";
import {
  fill,
  freePort,
  newFolder,
  startMail,
  startServer,
} from "../programs.ts";

const secret = "c0ffee".repeat(10);

const press = async (page: Page, name: string | RegExp) => {
  const button = page.getByRole("button", { name }).first();
  await expect(button).toBeEnabled();
  await button.press("Enter");
};

/** What the computers of the sample say when their agents are told to stop. */
async function handBack(url: string, jobs: string[]) {
  const headers = {
    Authorization: `Bearer ${secret}`,
    "Content-Type": "application/json",
    "Job-Token": "sample",
  };
  for (const jobId of jobs) {
    const answer = await fetch(`${url}/commands/broke-off`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        commandId: randomUUID(),
        jobId,
        delivery: 1,
        why: "paused",
        reason: "Paused",
        usage: [],
      }),
    });
    expect(answer.status).toBe(200);
  }
}

/** Opens General in the app, which speaks to this server. */
async function open(page: Page, pages: string, url: string, team?: string) {
  await page.goto("about:blank");
  await page.addInitScript(
    (state) => {
      (globalThis as { asmodeusTest?: unknown }).asmodeusTest = state;
    },
    { state: "ready", url, secret, ...(team && { team }) },
  );
  await page.goto(`${pages}/settings/general`);
  await expect(
    page.getByRole("heading", { name: "General", level: 1 }),
  ).toBeVisible();
}

test("an organisation moves to a team server and back", async ({
  page,
  pages,
}) => {
  test.setTimeout(90_000);
  const programs = process.env.ASMODEUS_PROGRAMS as string;
  const folder = newFolder("move");
  const ends: (() => unknown)[] = [
    () => rmSync(folder, { recursive: true, force: true }),
  ];
  try {
    const mail = await startMail();
    ends.push(mail.stop);
    fill(programs, folder, true);
    const data = join(folder, "data");
    const there = join(folder, "team");
    mkdirSync(there);
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    writeFileSync(
      join(there, "settings.json"),
      JSON.stringify({
        team: {
          address: url,
          mail: { server: mail.address, from: "Asmodeus <team@example.com>" },
        },
      }),
      { mode: 0o600 },
    );
    const team = await startServer(programs, there, "7ea".repeat(20), "", {
      address: `127.0.0.1:${port}`,
    });
    ends.push(team.stop);
    const moved: string[][] = [];
    let here = await startServer(programs, data, secret, pages, {
      moved: (to, session) => moved.push([to, session]),
    });
    ends.push(() => here.stop());
    const ask = async (from: string, path: string) =>
      (
        await fetch(from + path, {
          headers: { Authorization: `Bearer ${secret}` },
        })
      ).json();
    const work = async (from: string) =>
      JSON.stringify([
        await ask(from, "/tickets"),
        await ask(from, "/ideas"),
        await ask(from, "/people"),
      ]);
    const { runs } = (await ask(here.url, "/runs")) as RunList;
    const jobs = runs
      .filter((run) => run.state === "working")
      .map((run) => run.jobId);
    const command = (...args: string[]) =>
      execFileSync(join(programs, "server"), args, {
        env: { ...process.env, ASMODEUS_DATA: there },
        encoding: "utf8",
      });

    await open(page, pages, here.url);
    await page.getByRole("radio", { name: "A team server" }).press("Space");
    await page.getByLabel("Address of the team server").fill(url);
    await page.getByLabel("Set-up code").fill("WRONG");
    await page.getByLabel("Your email").fill("owner@example.com");
    await press(page, "Begin the move");
    await expect(page.getByRole("alert")).toContainText("does not work");
    const code = command("setup-code").split("\n")[0] as string;
    await page.getByLabel("Set-up code").fill(code);
    await press(page, "Begin the move");
    // The move waits for the agents. They tell the server that they stopped.
    await expect(page.getByRole("status")).toHaveText("Stopping the agents");
    await handBack(here.url, jobs);
    await press(page, "Use a link by email");
    await expect(page.getByText(/^A link is on its way to/)).toBeVisible();
    await expect.poll(() => mail.mails.length).toBe(1);
    const link = /http:\/\/\S+\/sign-in\/link\?link=\S+/.exec(
      mail.mails[0] ?? "",
    )?.[0];
    const opened = await (await fetch(link as string)).text();
    const back = /href="asmodeus:\/\/open([^"]+)"/.exec(opened)?.[1];
    await page.evaluate((to) => {
      dispatchEvent(new CustomEvent("asmodeus-link", { detail: to }));
    }, back as string);
    await expect(
      page.getByRole("button", { name: "Switch over" }),
    ).toBeEnabled();
    const before = await work(here.url);
    await press(page, "Switch over");
    await expect(
      page.getByText(`Everything is at 127.0.0.1:${port} now`),
    ).toBeVisible();
    await expect(page.getByText("What is not moved")).toBeVisible();
    await expect.poll(() => moved.length).toBe(1);
    const [address, session] = moved[0] as [string, string];
    expect(address).toBe(url);

    // Now the app starts for the team server, signed in already.
    await here.stop();
    const own = join(data, "team-server");
    here = await startServer(programs, own, secret, pages, {
      team: url,
      kept: session,
      home: data,
    });
    expect(await work(here.url)).toBe(before);
    await open(page, pages, here.url, url);
    await expect(page.getByText("The old copy on this computer")).toBeVisible();

    // And back again.
    await page.getByRole("radio", { name: "Local only" }).press("Space");
    await press(page, "Move it here");
    await expect(
      page.getByText("Everything is on this computer now"),
    ).toBeVisible();
    await here.stop();
    here = await startServer(programs, data, secret, pages);
    expect(await work(here.url)).toBe(before);
    await open(page, pages, here.url);
    await expect(page.getByRole("radio", { name: "Local only" })).toBeChecked();
    // The team server keeps an old copy that takes no new organisation unasked.
    expect(() => command("setup-code")).toThrow();
    expect(command("setup-code", "--replace")).toContain("24 hours");
  } finally {
    for (const end of ends.reverse()) await end();
  }
});
