import { existsSync } from "node:fs";
import { chmod, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import type { StartReport } from "@asmodeus/contracts";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { hasDocker } from "../app/database.ts";
import { type Computer, foldersOf, readComputer } from "../computer.ts";
import { spaceReady } from "../sandbox/ready.ts";
import { makeProduct } from "./product.ts";
import { lookAt } from "./read.ts";
import { startCode } from "./start.ts";
import { computer, run, temporary, write } from "./testing.ts";

const docker = await hasDocker(process.env);
const online = await new Promise<boolean>((done) => {
  const socket = connect({ host: "registry.npmjs.org", port: 443 });
  socket.setTimeout(3000, () => socket.destroy(new Error("late")));
  socket.on("connect", () => {
    socket.destroy();
    done(true);
  });
  socket.on("error", () => done(false));
});
const { ready } = await spaceReady();

let root: string;
beforeEach(async () => {
  root = await temporary();
});
afterEach(() => rm(root, { recursive: true, force: true }));

const tool = {
  name: "My *Notes*",
  about: "Keeps short notes.",
  starter: false,
  needs: ["go"],
};
const web = {
  name: "Tom's “Shop”",
  about: "Sells pots.",
  starter: true,
  needs: ["node", "docker"],
};
const make = (
  product: typeof tool,
  from = "~/code/notes",
  here: Computer = computer,
) =>
  makeProduct(from, product, {
    computer: here,
    env: process.env,
    home: root,
  });
const place = () => join(root, "code/notes");

describe("the folder of a new product", () => {
  test("is nearly empty for the agents, with a first commit", async () => {
    expect(await make(tool)).toBe(place());
    expect(run(place(), "ls-tree", "-r", "--name-only", "main")).toBe(
      "README.md",
    );
    expect(await readFile(join(place(), "README.md"), "utf8")).toBe(
      "# My \\*Notes\\*\n\nKeeps short notes.\n",
    );
    expect(run(place(), "remote")).toBe("");
    const [found] = await lookAt(place(), { data: root, computer, home: root });
    expect(found).toMatchObject({ git: "ready", unsaved: 0, hasRules: false });
    // Nothing is left beside it.
    expect(await readdir(join(root, "code"))).toEqual(["notes"]);
  });

  test("may be there already when it is empty", async () => {
    await mkdir(place(), { recursive: true });
    await write(place(), { ".DS_Store": "x" });
    await make(tool);
    expect(run(place(), "status", "--porcelain")).toBe("");
  });

  test("is never made over something, or inside a repository", async () => {
    await write(place(), { "mine.txt": "mine" });
    await expect(make(tool)).rejects.toThrow("something in this folder");
    expect(await readdir(place())).toEqual(["mine.txt"]);
    await expect(make(tool, "~/code/notes/mine.txt")).rejects.toThrow("file");
    await expect(make(tool, "~/")).rejects.toThrow("Name a new folder");
    await expect(make(tool, "notes")).rejects.toThrow("Name a new folder");
    run(place(), "init", "-q");
    await expect(make(tool, "~/code/notes/inner")).rejects.toThrow("part of");
  });

  test("is not made when this computer lacks something", async () => {
    await expect(make(tool, undefined, {})).rejects.toThrow(
      /^Go is not on this computer\. Install it with: /,
    );
    expect(existsSync(place())).toBe(false);
  });

  test.skipIf(process.getuid?.() === 0)(
    "says when it cannot be made there",
    async () => {
      await mkdir(join(root, "closed"));
      await chmod(join(root, "closed"), 0o500);
      await expect(make(tool, "~/closed/a")).rejects.toThrow("cannot be made");
      await chmod(join(root, "closed"), 0o700);
    },
  );
});

describe.skipIf(!docker)("the starter for web apps", () => {
  const here: Computer = {
    node: { version: "24.0.0" },
    docker: { version: "29" },
  };

  test("gets the name of the product, and code reads how it runs", async () => {
    await make(web, undefined, here);
    expect(
      JSON.parse(await readFile(join(place(), "package.json"), "utf8")).name,
    ).toBe("tom-s-shop");
    expect(
      await readFile(join(place(), "package-lock.json"), "utf8"),
    ).not.toContain("new-product");
    expect(await readFile(join(place(), "lib/product.ts"), "utf8")).toContain(
      'product = "Tom\'s “Shop”";',
    );
    const files = run(place(), "ls-tree", "-r", "--name-only", "main");
    for (const one of [".env.example", ".gitignore", "AGENTS.md"])
      expect(files.split("\n")).toContain(one);
    const [found] = await lookAt(place(), {
      data: root,
      computer: here,
      home: root,
    });
    expect(found).toMatchObject({
      git: "ready",
      hasRules: true,
      hasTests: true,
      missing: [],
      run: {
        kind: "opens",
        install: "npm ci --ignore-scripts --no-audit --no-fund",
        start: "npm run dev -- --port {port}",
        test: "npm test",
        database: {
          kind: "postgres",
          setting: "DATABASE_URL",
          migrate: "npm run migrate",
        },
      },
    });
  });

  // Its own tests run too, with the journey through the page that opens.
  test.skipIf(!ready || !online)(
    "opens and passes its tests from an empty folder, without a model",
    async () => {
      const real = await readComputer();
      await make(web, undefined, real);
      const found = await lookAt(place(), {
        data: root,
        computer: real,
        home: root,
      });
      const stop = new AbortController();
      const reports: StartReport[] = [];
      let page = "";
      await startCode(found, {
        data: join(root, "data"),
        env: process.env,
        toolchains: foldersOf(real),
        signal: stop.signal,
        keep: 1,
        beat: 500,
        report: async (one) => {
          reports.push(one);
          if (one.address && !page)
            page = await fetch(one.address).then((answer) => answer.text());
        },
      });
      expect(reports.at(-1)?.parts[0]).toMatchObject({
        went: "started",
        tests: { outcome: "passed", passed: 7 },
      });
      expect(page).toContain("Tom&#x27;s “Shop”");
    },
    240_000,
  );
});
