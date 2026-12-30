import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FiledDocument, Repository } from "@asmodeus/contracts";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createFiler } from "./filing.ts";

let root: string;
let place: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: place, encoding: "utf8" }).trim();
const path = "docs/ideas/IDEA-1/brief.md";
const print = (text: string) => createHash("sha256").update(text).digest("hex");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "filing-"));
  place = join(root, "shop");
  await mkdir(place);
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  await writeFile(join(place, "a.txt"), "one\n");
  git("add", ".");
  git("commit", "-qm", "start");
});
afterEach(() => rm(root, { recursive: true, force: true }));

function made() {
  const document: FiledDocument = {
    documentId: "d1",
    repositoryId: "r1",
    file: path,
    content: "# Pay later\n\nGröße\n",
    title: "IDEA-1 Pay later",
  };
  const reports: string[] = [];
  const look = createFiler({
    data: join(root, "data"),
    server: {
      filedDocuments: async () => [document],
      repository: async () => ({ place, mainBranch: "main" }) as Repository,
      async reportFiled({ files }) {
        for (const one of files) {
          reports.push(one.content);
          document.filed = print(one.content);
        }
      },
    },
  });
  return { document, reports, look };
}

test("a signed document becomes a file on main, once", async () => {
  const { document, reports, look } = made();
  expect(await look()).toEqual([]);
  expect(await readFile(join(place, path), "utf8")).toBe(document.content);
  expect(git("log", "-1", "--format=%s")).toBe("docs: IDEA-1 Pay later");
  expect(git("status", "--porcelain")).toBe("");
  const tip = git("rev-parse", "main");
  await look();
  expect(git("rev-parse", "main")).toBe(tip);
  expect(reports).toEqual([document.content]);

  // Signed again: the file follows.
  document.content = "# Pay much later\n";
  await look();
  expect(await readFile(join(place, path), "utf8")).toBe(document.content);
});

test("a file that a person changed is reported and never written over", async () => {
  const { document, reports, look } = made();
  await look();
  await writeFile(join(place, path), "Mine\n");
  git("commit", "-qam", "my words");
  document.content = "# Signed again\n";
  await look();
  expect(reports.at(-1)).toBe("Mine\n");
  expect(await readFile(join(place, path), "utf8")).toBe("Mine\n");
});

test("a file that a person took away stays away", async () => {
  const { look } = made();
  await look();
  git("rm", "-q", path);
  git("commit", "-qm", "gone");
  const tip = git("rev-parse", "main");
  await look();
  expect(git("rev-parse", "main")).toBe(tip);
});

test("work that is not in Git is kept, and a link is not followed", async () => {
  const { reports, look } = made();
  await mkdir(join(place, "docs/ideas/IDEA-1"), { recursive: true });
  await writeFile(join(place, path), "not saved\n");
  expect(await look()).toHaveLength(1);
  expect(await readFile(join(place, path), "utf8")).toBe("not saved\n");
  await rm(join(place, "docs"), { recursive: true });

  await symlink(root, join(place, "docs"));
  git("add", ".");
  git("commit", "-qm", "link");
  const tip = git("rev-parse", "main");
  await look();
  expect(git("rev-parse", "main")).toBe(tip);
  expect(reports).toEqual([]);
});
