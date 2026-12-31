// A person comes to a team server from another computer: the app there speaks to
// a small server of its own, which passes everything on.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../fixtures.ts";
import {
  fill,
  freePort,
  newFolder,
  startMail,
  startServer,
} from "../programs.ts";

const secret = "c0ffee".repeat(10);

test("an invited person signs in with a link, joins and works in the team", async ({
  page,
  pages,
}) => {
  const programs = process.env.ASMODEUS_PROGRAMS as string;
  const folder = newFolder("join");
  const ends: (() => unknown)[] = [
    () => rmSync(folder, { recursive: true, force: true }),
  ];
  try {
    const mail = await startMail();
    ends.push(mail.stop);
    const people = fill(programs, folder, false);
    const owner = people.niklaus?.session as string;
    const data = join(folder, "data");
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    writeFileSync(
      join(data, "settings.json"),
      JSON.stringify({
        team: {
          address: url,
          mail: { server: mail.address, from: "Asmodeus <team@example.com>" },
        },
      }),
      { mode: 0o600 },
    );
    const team = await startServer(programs, data, owner, "", {
      address: `127.0.0.1:${port}`,
    });
    ends.push(team.stop);
    const ask = (path: string, session: string, body?: unknown) =>
      fetch(url + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${session}`,
          "Content-Type": "application/json",
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    const invited = await ask("/people/invites", owner, {
      invites: [{ email: "kim@example.com", role: "qa" }],
    });
    expect(invited.status).toBe(200);

    // The other computer.
    const sessions: string[] = [];
    const here = await startServer(
      programs,
      join(folder, "other"),
      secret,
      pages,
      { team: url, session: (one) => sessions.push(one) },
    );
    ends.push(here.stop);
    await page.addInitScript(
      (state) => {
        (globalThis as { asmodeusTest?: unknown }).asmodeusTest = state;
      },
      { state: "ready", url: here.url, secret, team: url },
    );
    await page.goto(pages);
    await page.getByLabel("Work email").fill("kim@example.com");
    await page
      .getByRole("button", { name: "Email me a sign-in link" })
      .press("Enter");
    await expect(page.getByText(/a link is on its way/)).toBeVisible();
    await expect.poll(() => mails(mail.mails, "kim@example.com")).toBe(1);
    const link = /http:\/\/\S+\/sign-in\/link\?link=\S+/.exec(
      mail.mails.find((one) => one.includes("kim@example.com")) ?? "",
    )?.[0];
    // The browser of the person opens it, and leads to the app.
    const opened = await (await fetch(link as string)).text();
    const back = /href="asmodeus:\/\/open([^"]+)"/.exec(opened)?.[1];
    expect(back).toMatch(/^\/sign-in\?link=/);
    const follow = () =>
      page.evaluate((to) => {
        dispatchEvent(new CustomEvent("asmodeus-link", { detail: to }));
      }, back as string);
    await follow();

    await expect(
      page.getByRole("heading", { name: "Choose an organisation" }),
    ).toBeVisible();
    await expect(page.getByText("kim@example.com").first()).toBeVisible();
    await expect(page.getByText(/^Invited by Niklaus as QA/)).toBeVisible();
    await page.getByRole("button", { name: /^Join/ }).press("Enter");
    await expect(
      page.getByRole("heading", { name: /^Connect the AI/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: /^Later/ }).press("Enter");
    await expect(
      page.getByRole("heading", { name: /^You joined/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Go to Home" }).press("Enter");
    await expect(page.getByRole("link", { name: "Tickets" })).toBeVisible();

    // The app shell got the session, and the page never did.
    expect(sessions).toHaveLength(2);
    expect(sessions[0]).toBe(sessions[1]);
    const kept = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    );
    expect(kept).not.toContain(sessions[0]);

    // What happens in the team arrives here at once, and signing out ends it.
    const session = sessions[0] as string;
    const { computers } = (await (await ask("/computers", session)).json()) as {
      computers: { id: string }[];
    };
    await fetch(`${url}/computers/${computers[0]?.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session}` },
    });
    await expect(
      page.getByRole("heading", { name: "Sign in to Asmodeus" }),
    ).toBeVisible();
    // A link works once.
    await follow();
    await expect(page.getByRole("alert")).toContainText("Ask for a new one");
  } finally {
    for (const end of ends.reverse()) await end();
  }
});

const mails = (all: string[], to: string) =>
  all.filter((one) => one.includes(`To: <${to}>`)).length;
