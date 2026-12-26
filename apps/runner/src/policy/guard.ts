// Runs inside a closed space, in front of the programs that a rule names and in
// front of every shell that the coding tool opens. It reaches nothing but the
// files beside it, and can tell the runner what has to be asked.
import { spawnSync } from "node:child_process";
import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { request } from "node:http";
import { constants as system } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { judgeCommand, judgeLine, type Rules, refusal } from "./rules.ts";

// Where the runner listens, through the only way out of the space.
const wishHost = "wishes.asmodeus.invalid";

interface Told {
  rules: Rules;
  /** The port of the proxy of the space. */
  port: number;
  /** The tool asks about its own lines, so a line that cannot be read runs. */
  toolAsks: boolean;
}

const here = dirname(fileURLToPath(import.meta.url));

function tell(port: number, wish: unknown): Promise<void> {
  return new Promise((done) => {
    const sent = request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: `http://${wishHost}/`,
        headers: { host: wishHost },
        timeout: 5000,
      },
      (answer) => answer.resume().on("end", done),
    );
    sent.on("error", () => done());
    sent.on("timeout", () => sent.destroy());
    sent.end(JSON.stringify(wish));
  });
}

/** The program of that name further down the path. */
function real(name: string): string | undefined {
  for (const folder of (process.env.PATH ?? "").split(delimiter)) {
    if (!folder || folder === join(here, "bin")) continue;
    const path = join(folder, name);
    try {
      accessSync(path, constants.X_OK);
      if (statSync(path).isFile()) return path;
    } catch {}
  }
  return undefined;
}

async function main([kind, name, ...args]: string[]): Promise<number> {
  const told: Told = JSON.parse(readFileSync(join(here, "rules.json"), "utf8"));
  const { rules } = told;
  const cwd = process.cwd();
  let found: ReturnType<typeof judgeCommand>;
  if (kind === "line") {
    // The arguments of the shell: flags, and after "-c" the line itself.
    const at = args.findIndex((arg) => /^-[A-Za-z]*c[A-Za-z]*$/.test(arg));
    const line =
      at < 0 ? undefined : args.slice(at + 1).find((a) => !/^[-+]/.test(a));
    found =
      line === undefined
        ? judgeCommand(["sh", ...args], { ...rules, lenient: true }, cwd)
        : judgeLine(line, { ...rules, lenient: told.toolAsks }, cwd);
  } else found = judgeCommand([name as string, ...args], rules, cwd);

  if (found.verdict !== "run") {
    if (found.verdict === "ask")
      await tell(told.port, {
        wish: found.wish,
        ...(found.ecosystem ? { ecosystem: found.ecosystem } : {}),
      });
    process.stderr.write(`${refusal(found)}\n`);
    return 126;
  }
  if (kind === "line") return 0;
  const program = real(name as string);
  if (!program) {
    process.stderr.write(`${name}: command not found\n`);
    return 127;
  }
  const ran = spawnSync(program, args, { stdio: "inherit" });
  if (ran.error) {
    process.stderr.write(`${name}: ${ran.error.message}\n`);
    return 126;
  }
  return ran.status ?? 128 + (system.signals[ran.signal ?? "SIGTERM"] ?? 0);
}

process.exitCode = await main(process.argv.slice(2));
