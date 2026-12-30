import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, vi } from "vitest";
import { madeUpServer, work } from "../src/chat/testing.ts";
import { createMadeUp, wishesOf } from "./made-up.ts";

test.each([
  ["Who may see an invoice?", "question"],
  ["how does the export work", "question"],
  ["Rename Client to Member everywhere.", "exact"],
  ["There is a typo on the settings page.", "quick_fix"],
  ["The export does not work", "quick_fix"],
  ["Change the VAT rate to 21%.", "clear_change", "money"],
  ["Change how long a password lasts", "clear_change", "sign_in"],
  ["Add a filter to the list of orders", "clear_change"],
  ["It should work better", "idea"],
  ["Plan the week together", "idea"],
])("%s", (text, kind, risk?: string) => {
  expect(wishesOf(text)).toMatchObject([
    { kind, risks: risk ? [risk] : [], urgent: false },
  ]);
});

test("unsure, urgent and how it was understood", () => {
  expect(wishesOf("Maybe something with a calendar")).toMatchObject([
    { kind: "idea", sure: false, question: expect.stringMatching(/\?$/) },
  ]);
  expect(wishesOf("the shop is down.")).toMatchObject([
    { urgent: true, understood: "The shop is down" },
  ]);
  expect(wishesOf("x".repeat(200))[0]?.understood).toHaveLength(80);
});

test("several wishes only when the parts are long enough", () => {
  const kinds = (text: string) => wishesOf(text).map((w) => w.kind);
  expect(
    kinds("Fix the typo on checkout, and also add an export button"),
  ).toEqual(["quick_fix", "clear_change"]);
  expect(kinds("Add a date filter; the login page is broken")).toEqual([
    "clear_change",
    "quick_fix",
  ]);
  expect(kinds("Thanks. Add a date filter.")).toHaveLength(1);
  expect(kinds("Add a date filter. Can you do that?")).toEqual(["question"]);
});

test("it answers both steps", async () => {
  const think = createMadeUp(0);
  const signal = new AbortController().signal;
  expect(await think(work(), signal)).toEqual({
    wishes: wishesOf("Add a filter"),
    usage: [],
  });
  expect(await think(work({ step: "answering" }), signal)).toEqual({
    text: expect.stringContaining("made-up"),
    usage: [],
  });
});

const here = dirname(fileURLToPath(import.meta.url));

/** Every file that a program loads. Imports of types only are erased. */
function graph(from: string, found = new Set<string>()) {
  if (found.has(from)) return found;
  found.add(from);
  const code = readFileSync(from, "utf8").replace(
    /^(import|export) type [^;]*;/gm,
    "",
  );
  for (const [, name] of code.matchAll(
    /(?:\bfrom|\bimport)\s*\(?\s*"([^"]+)"/g,
  )) {
    if (name?.startsWith(".")) graph(join(dirname(from), name), found);
    else found.add(name as string);
  }
  return found;
}

test("the sample cannot start a coding tool", () => {
  const all = [...graph(join(here, "main.ts"))];
  const files = all
    .filter((one) => one.startsWith("/"))
    .map((one) => relative(join(here, ".."), one))
    .sort();
  // A new file here has to be one that starts no program.
  expect(files).toEqual([
    "dev/at-work.ts",
    "dev/checks.ts",
    "dev/connect.ts",
    "dev/made-up.ts",
    "dev/main.ts",
    "src/by-app.ts",
    "src/chat/answers.ts",
    "src/chat/checks.ts",
    "src/chat/client.ts",
    "src/chat/runner.ts",
    "src/connect/loop.ts",
    "src/jobs/server.ts",
    "src/server.ts",
  ]);
  for (const name of all.filter((one) => !one.startsWith("/"))) {
    expect(name).toMatch(/^node:/);
    expect(name).not.toBe("node:child_process");
  }
});

test("started by the app it answers, and ends with the app", async () => {
  const server = await madeUpServer([work({ step: "answering" })]);
  const data = mkdtempSync(join(tmpdir(), "sample-"));
  const child = spawn(process.execPath, [join(here, "main.ts"), "--app"], {
    env: { PATH: process.env.PATH ?? "", ASMODEUS_DATA: data },
    stdio: ["pipe", "pipe", "inherit"],
  });
  try {
    const ended = once(child, "exit");
    child.stdin.write(
      `${JSON.stringify({ secret: "s".repeat(43), server: server.url })}\n`,
    );
    await vi.waitFor(() => expect(server.answers()).toHaveLength(1), {
      timeout: 15_000,
    });
    expect(server.answers()[0]?.body).toMatchObject({
      text: expect.stringContaining("made-up"),
    });
    child.stdin.end();
    expect((await ended)[0]).toBe(0);
  } finally {
    child.kill("SIGKILL");
    server.close();
    rmSync(data, { recursive: true, force: true });
  }
}, 20_000);
