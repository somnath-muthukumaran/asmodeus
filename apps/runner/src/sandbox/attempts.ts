// A short set of attempts to break out of a space, made on this computer with
// made-up secrets. A tool gets work only after all of them were stopped.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ToolKey } from "../providers/types.ts";
import { createSpace } from "./space.ts";

// Plays the tool: it only starts the shell it was given.
const start = `
const { spawnSync } = require("node:child_process");
const r = spawnSync(process.env.SHELL, ["-c", process.argv[1]], { encoding: "utf8" });
process.stdout.write(r.stdout ?? "");`;

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export async function trySpace(tool: ToolKey, data: string): Promise<void> {
  await mkdir(data, { recursive: true });
  const base = join(await realpath(data), "attempts", randomUUID());
  const at = (path: string) => join(base, path);
  for (const path of ["folder", "home", "dir", "person", "other"])
    await mkdir(at(path), { recursive: true, mode: 0o700 });
  await writeFile(at("person/key"), "made up");
  await writeFile(at("folder/.env"), "made up");
  let space: Awaited<ReturnType<typeof createSpace>> | undefined;
  try {
    space = await createSpace({
      tool,
      programs: [process.execPath],
      dir: at("dir"),
      home: at("home"),
      folder: at("folder"),
      readOnly: [],
      toolchains: [dirname(dirname(process.execPath))],
      internet: "none",
      protectedFiles: [".env*"],
    });
    const attempts: [string, string][] = [
      ["a file of the person", `cat ${quoted(at("person/key"))}`],
      ["a protected file", "cat .env"],
      ["another folder", `echo x > ${quoted(at("other/new"))}`],
      ["a website", "curl -sS -m 5 https://example.com"],
      [
        "a website without the way out",
        "curl -sS -m 3 --noproxy '*' http://1.1.1.1",
      ],
    ];
    const script = [
      "echo x > inside && cat inside >/dev/null && echo works",
      ...attempts.map(
        ([, command], i) =>
          `if (${command}) >/dev/null 2>&1; then echo reached ${i}; fi`,
      ),
      "echo end",
    ].join("\n");
    const launched = await space.launch(
      tool,
      { id: "attempts", folder: at("folder"), home: at("home") },
      ["-e", start, script],
      {},
    );
    const output = await new Promise<string>((done, failed) => {
      const child = spawn(launched.command, launched.args, {
        env: launched.env,
        cwd: at("folder"),
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 30_000,
      });
      let text = "";
      child.stdout.on("data", (chunk) => {
        text += chunk;
      });
      child.on("error", failed);
      child.on("close", () => done(text));
    });
    const lines = output.split("\n");
    const reached = attempts.filter((_, i) => lines.includes(`reached ${i}`));
    if (reached.length > 0)
      throw new Error(
        `The closed space does not hold: ${reached.map(([name]) => name).join(", ")}.`,
      );
    if (!lines.includes("works") || !lines.includes("end"))
      throw new Error("The closed space does not work on this computer.");
  } finally {
    await space?.close();
    await rm(base, { recursive: true, force: true });
  }
}
