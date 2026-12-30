// For trying it by hand: what is found in a folder or at an address, and with
// --start how it starts. No server and no model.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StartReport } from "@asmodeus/contracts";
import { foldersOf, readComputer } from "../computer.ts";
import { lookAt, Problem } from "./read.ts";
import { endStarts, startCode } from "./start.ts";

const [from, ...flags] = process.argv.slice(2);
if (!from) {
  console.log("node src/connect/try.ts <folder or address> [--start]");
  process.exit(1);
}
const data = await mkdtemp(join(tmpdir(), "connect-"));
const env = process.env;
const stop = new AbortController();
process.once("SIGINT", () => stop.abort());
try {
  const computer = await readComputer(env, data);
  const found = await lookAt(from, { data, computer });
  console.log(JSON.stringify(found, null, 2));
  if (flags.includes("--start")) {
    const began = Date.now();
    let last: StartReport | undefined;
    let doing = "";
    await startCode(found, {
      data,
      env,
      toolchains: foldersOf(computer),
      signal: stop.signal,
      keep: 0,
      async report(one) {
        if (one.address || !last?.address) last = one;
        if (one.doing && one.doing !== doing) console.error(one.doing);
        doing = one.doing ?? "";
      },
    });
    console.log(JSON.stringify(last, null, 2));
    console.log(`${Math.round((Date.now() - began) / 1000)} seconds`);
  }
} catch (error) {
  if (!(error instanceof Problem)) throw error;
  console.log(error.message);
  process.exitCode = 1;
} finally {
  await endStarts({ data, env });
  await rm(data, { recursive: true, force: true });
}
