import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { repository, temporary } from "../connect/testing.ts";
import { createReach } from "./reach.ts";

let root = "";
beforeAll(async () => {
  root = await temporary();
  await repository(join(root, "web"), { "a.txt": "a" });
});
afterAll(() => rm(root, { recursive: true, force: true }));

test("names the repositories that cannot be opened here", async () => {
  const at = (id: string, mainBranch = "main") => ({
    id,
    place: join(root, id),
    mainBranch,
  });
  const reach = createReach({
    env: { PATH: process.env.PATH },
    repositories: async () => [
      at("web"),
      at("gone"),
      { ...at("web", "other"), id: "no branch" },
    ],
  });
  expect(await reach()).toEqual(["gone", "no branch"]);
});

test("does not take a missing connection for a missing right", async () => {
  const reach = createReach({
    env: { PATH: process.env.PATH },
    repositories: async () => [
      { id: "a", place: "https://host.invalid/a.git", mainBranch: "main" },
    ],
  });
  expect(await reach()).toEqual([]);
}, 30_000);
