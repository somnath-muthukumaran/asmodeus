// Starts and ends the library's service for one run.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { kill, script } from "./processes.ts";
import type { ToolKey } from "./types.ts";

/** The one version of the library this layer was tried with. */
export const libraryVersion = "0.22.4";

export function requireVersion(name: string, found: string): void {
  if (found !== libraryVersion)
    throw new Error(
      `${name} ${found} is installed, only ${libraryVersion} is supported.`,
    );
}

async function checkLibrary() {
  for (const [name, up] of [
    ["@getpaseo/client", "../package.json"],
    ["@getpaseo/server", "../../../package.json"],
  ] as const) {
    const entry = import.meta.resolve(name);
    const file = await readFile(fileURLToPath(new URL(up, entry)), "utf8");
    requireVersion(name, JSON.parse(file).version);
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer().on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

export interface Daemon {
  url: string;
  password: string;
  pid: number;
  /** Resolves when the process is gone, however that happened. */
  exited: Promise<void>;
  stop(): Promise<void>;
}

export async function startDaemon(options: {
  tool: ToolKey;
  /** The run's data folder. */
  dir: string;
  startProgram: string;
  env: NodeJS.ProcessEnv;
}): Promise<Daemon> {
  await checkLibrary();
  const { tool, dir } = options;
  const paseoHome = join(dir, "service");
  // A home of the service's own: what it writes there never reaches the tool.
  const ownHome = join(dir, "service-home");
  await mkdir(paseoHome, { recursive: true, mode: 0o700 });
  await mkdir(ownHome, { recursive: true, mode: 0o700 });

  const others = ["claude", "codex", "opencode", "copilot", "pi", "omp"];
  const providers = Object.fromEntries(
    others.map((key) => [key, { enabled: false }]),
  );
  await writeFile(
    join(paseoHome, "config.json"),
    JSON.stringify({
      version: 1,
      daemon: {
        listen: "127.0.0.1:0",
        relay: { enabled: false },
        tools: { enabled: false },
        usage: { enabled: false },
        browserTools: { enabled: false },
        autoArchiveAfterMerge: false,
        enableTerminalAgentHooks: false,
      },
      pluginsEnabled: false,
      features: {
        dictation: { enabled: false },
        voiceMode: { enabled: false },
        webUi: { enabled: false },
      },
      agents: {
        providers: {
          ...providers,
          [tool]: {
            enabled: true,
            command: [options.startProgram],
            paseoTools: { enabled: false },
            ...(tool === "opencode"
              ? {
                  env: {
                    PASEO_OPENCODE_BRIDGE_PORT: String(await freePort()),
                  },
                }
              : {}),
          },
        },
      },
    }),
  );

  // The tool's home is not named here: what lies there, a sign-in among it,
  // is for the tool alone.
  const passed = ["PATH", "LANG", "USER", "LOGNAME"].flatMap((name) => {
    const value = options.env[name];
    return value ? [[name, value]] : [];
  });
  const env: Record<string, string> = {
    ...Object.fromEntries(passed),
    HOME: ownHome,
    PASEO_HOME: paseoHome,
    // The service runs git in the folder, outside any closed space. Nothing
    // of the folder's settings may start a program, and git reaches no server.
    GIT_ALLOW_PROTOCOL: "none",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "core.fsmonitor",
    GIT_CONFIG_VALUE_0: "false",
    GIT_CONFIG_KEY_1: "core.hooksPath",
    GIT_CONFIG_VALUE_1: "/dev/null",
  };
  const child = spawn(process.execPath, [script("daemon-child")], {
    env,
    cwd: dir,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const exited = new Promise<void>((done) => {
    child.once("exit", () => done());
    child.once("error", () => done());
  });
  const stop = async () => {
    if (child.connected) child.disconnect();
    const late = setTimeout(() => kill([child.pid as number]), 6000);
    await exited;
    clearTimeout(late);
  };
  const password = randomBytes(24).toString("hex");
  try {
    const port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("The service did not start in time.")),
        30_000,
      );
      child.once("message", (message: { port?: number; error?: string }) => {
        clearTimeout(timer);
        if (message.port) resolve(message.port);
        else reject(new Error(message.error ?? "The service did not start."));
      });
      exited.then(() => {
        clearTimeout(timer);
        reject(new Error("The service ended while starting."));
      });
      child.send({ password });
    });
    return {
      url: `ws://127.0.0.1:${port}/ws`,
      password,
      pid: child.pid as number,
      exited,
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
