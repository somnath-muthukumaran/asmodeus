import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DesignFile, Repository } from "@asmodeus/contracts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { changedHere, createDesignLook, createDesigns } from "./designs.ts";

let root: string;
let place: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "designs-"));
  place = join(root, "shop");
  await mkdir(place);
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function put(file: string, text: string, under = place) {
  await mkdir(dirname(join(under, file)), { recursive: true });
  await writeFile(join(under, file), text);
}
const print = (text: string) => createHash("sha256").update(text).digest("hex");

function made(at = place) {
  const kept = new Set<string>();
  const reports: string[][] = [];
  const server = {
    repositories: async () => [
      { id: "r1", place: at, mainBranch: "main" } as Repository,
    ],
    async reportDesigns(_: string, { files }: { files: DesignFile[] }) {
      const fingerprints = files
        .map((one) => one.fingerprint)
        .filter((one) => !kept.has(one));
      if (!fingerprints.length) reports.push(files.map((one) => one.file));
      return { fingerprints };
    },
    async sendDesign(_: string, text: string) {
      kept.add(print(text));
    },
  };
  const options = { data: join(root, "data"), server };
  return { kept, reports, options, look: createDesignLook(options) };
}

test("tells what stands in the folder, and again only after a change", async () => {
  const { kept, reports, look } = made();
  await put("docs/design/refunds/form/default.html", "<h1>Refund</h1>");
  await put("docs/design/notes.md", "no screen");
  await put("other/page.html", "no design");
  expect(await look(false)).toEqual([]);
  await look(false);
  expect(reports).toEqual([["refunds/form/default.html"]]);
  expect([...kept]).toEqual([print("<h1>Refund</h1>")]);
  await put("docs/design/start.html", "<h1>Start</h1>");
  await look(false);
  expect(reports.at(-1)).toEqual(["refunds/form/default.html", "start.html"]);
  await rm(join(place, "docs"), { recursive: true });
  await look(false);
  expect(reports.at(-1)).toEqual([]);
});

test("a new file is found while it runs", async () => {
  const { reports, options } = made();
  const running = createDesigns({ ...options, log: () => {}, every: 20 });
  await vi.waitFor(() => expect(reports).toEqual([[]]));
  await put("docs/design/start.html", "<h1>Start</h1>");
  await vi.waitFor(() => expect(reports.at(-1)).toEqual(["start.html"]));
  await running.close();
});

test("never follows a link, and leaves out secrets and large files", async () => {
  const { kept, reports, look } = made();
  await put("private.html", "outside", root);
  await put("inside/a.html", "outside", root);
  await put("docs/design/ok.html", "<p>ok</p>");
  await symlink(
    join(root, "private.html"),
    join(place, "docs/design/link.html"),
  );
  await symlink(join(root, "inside"), join(place, "docs/design/linked"));
  await put(
    "docs/design/key.html",
    `<p>AKIA${"ABCDEFGHIJKLMNOP"} -----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----</p>`,
  );
  await put("docs/design/large.html", "a".repeat(1_000_001));
  await look(false);
  expect(reports).toEqual([["ok.html"]]);
  expect(kept.size).toBe(1);

  await rm(join(place, "docs/design"), { recursive: true });
  await symlink(join(root, "inside"), join(place, "docs/design"));
  await look(false);
  expect(reports.at(-1)).toEqual([]);
});

test("a folder that is not here says nothing", async () => {
  const { reports, look } = made(join(root, "elsewhere"));
  expect(await look(true)).toEqual([]);
  expect(reports).toEqual([]);
});

test("an address is read from its main branch, and not each time", async () => {
  await put("docs/design/start.html", "<h1>Größe</h1>");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: place, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("add", ".");
  git("commit", "-qm", "start");
  await put("docs/design/later.html", "not committed");
  const { kept, reports, options } = made();
  const look = createDesignLook({ ...options, far: () => true });
  await look(false);
  expect(reports).toEqual([]);
  expect(await look(true)).toEqual([]);
  expect(reports).toEqual([["start.html"]]);
  expect(kept.has(print("<h1>Größe</h1>"))).toBe(true);
});

test("says which files the person of this computer changed last", async () => {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: place, stdio: "pipe" });
  const by = (email: string) => {
    git("config", "user.email", email);
    git("config", "user.name", "Somebody");
  };
  const all = ["a.html", "b.html", "c.html", "d.html"];
  expect(await changedHere(place, all)).toEqual(new Set());
  git("init", "-q");
  by("other@example.com");
  for (const file of ["a.html", "b.html"])
    await put(`docs/design/${file}`, "x");
  git("add", ".");
  git("commit", "-qm", "first");
  by("me@example.com");
  await put("docs/design/c.html", "x");
  git("add", ".");
  git("commit", "-qm", "second");
  await put("docs/design/b.html", "changed");
  await put("docs/design/d.html", "new");
  // A program in the settings of the folder is not started.
  git("config", "core.fsmonitor", `touch ${join(root, "started")}; true`);
  expect(await changedHere(place, all)).toEqual(
    new Set(["b.html", "c.html", "d.html"]),
  );
  await expect(access(join(root, "started"))).rejects.toThrow();
});
