// The start program the library is given in place of a tool. It asks the runner
// how the tool is to be started and then passes everything through.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Launched } from "./types.ts";

const [, , spec, ...args] = process.argv;
const { url } = JSON.parse(readFileSync(spec as string, "utf8"));

const answer = await fetch(url, {
  method: "POST",
  body: JSON.stringify({ args, env: process.env, pid: process.pid }),
});
if (!answer.ok) {
  process.stderr.write(`The tool was not started: ${await answer.text()}\n`);
  process.exit(1);
}
const launched = (await answer.json()) as Launched;
const tool = spawn(launched.command, launched.args, {
  env: launched.env,
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => tool.kill(signal));
tool.on("error", (error) => {
  process.stderr.write(`The tool was not started: ${error.message}\n`);
  process.exit(1);
});
tool.on("exit", (code) => process.exit(code ?? 1));
