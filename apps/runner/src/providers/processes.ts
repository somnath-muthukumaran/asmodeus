// Looking after the programs a run starts.
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Path of a program of this folder, from the sources or from the build. */
export function script(name: string): string {
  const ending = import.meta.url.endsWith(".ts") ? "ts" : "js";
  return fileURLToPath(new URL(`./${name}.${ending}`, import.meta.url));
}

function table(): Map<number, number[]> {
  const list = execFileSync("ps", ["-A", "-o", "pid=,ppid="], {
    encoding: "utf8",
  });
  const children = new Map<number, number[]>();
  for (const line of list.trim().split("\n")) {
    const [pid, parent] = line.trim().split(/\s+/).map(Number) as [
      number,
      number,
    ];
    children.set(parent, [...(children.get(parent) ?? []), pid]);
  }
  return children;
}

/** The processes started directly by one of these. */
export function childrenOf(roots: number[]): number[] {
  const children = table();
  return roots.flatMap((pid) => children.get(pid) ?? []);
}

/** Every process below one of these, without these themselves. */
export function below(roots: number[]): number[] {
  const children = table();
  const found: number[] = [];
  const walk = (pid: number) => {
    for (const child of children.get(pid) ?? []) {
      found.push(child);
      walk(child);
    }
  };
  roots.forEach(walk);
  return found.filter((pid) => !roots.includes(pid));
}

export function kill(pids: number[]): void {
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}

/**
 * Runs a short command and ends all of it after the time limit.
 * The output stays with the caller: it can name the person's account.
 */
export function ask(
  command: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; cwd: string; limit: number },
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: options.env,
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    let output = "";
    const collect = (chunk: Buffer) => {
      if (output.length < 100_000) output += chunk;
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const end = (code: number | null) => {
      clearTimeout(timer);
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ code, output });
    };
    const timer = setTimeout(() => {
      if (child.pid) kill([...below([child.pid]), child.pid]);
      end(null);
    }, options.limit);
    child.on("error", () => end(null));
    child.on("close", end);
  });
}
