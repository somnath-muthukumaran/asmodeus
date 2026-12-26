// One start program for each run, and the small local service it asks.
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { script } from "./processes.ts";
import { rewriteArgs, toolEnv } from "./settings.ts";
import type { Launch, RunPlace, ToolKey } from "./types.ts";

export interface StartProgram {
  path: string;
  /** Why the last start was refused. */
  failure(): string | undefined;
  /** The process ids of the start programs that ran a tool. */
  pids(): number[];
  /** Programs between a start program and its tool. */
  levels(): number;
  close(): void;
}

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export async function createStartProgram(options: {
  dir: string;
  tool: ToolKey;
  run: RunPlace;
  launch: Launch;
  noTools?: boolean;
}): Promise<StartProgram> {
  const { dir, tool, run, launch } = options;
  const secret = `/${randomBytes(24).toString("hex")}`;
  const pids: number[] = [];
  let failure: string | undefined;
  let levels = 0;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", async () => {
      if (req.url !== secret) {
        res.writeHead(404).end();
        return;
      }
      try {
        const asked = JSON.parse(body);
        const launched = await launch(
          tool,
          run,
          rewriteArgs(tool, asked.args, options.noTools),
          toolEnv(tool, asked.env, run.home),
        );
        pids.push(asked.pid);
        levels = launched.levels ?? 0;
        res.end(JSON.stringify(launched));
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
        res.writeHead(500).end(failure);
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  server.unref();
  const { port } = server.address() as AddressInfo;
  const spec = join(dir, "start.json");
  await writeFile(
    spec,
    JSON.stringify({ url: `http://127.0.0.1:${port}${secret}` }),
    { mode: 0o600 },
  );
  const path = join(dir, `start-${tool}`);
  const shim = script("shim");
  await writeFile(
    path,
    `#!/bin/sh\nexec ${[process.execPath, shim, spec].map(quoted).join(" ")} "$@"\n`,
    { mode: 0o700 },
  );
  return {
    path,
    failure: () => failure,
    pids: () => [...pids],
    levels: () => levels,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
