// The desktop app starts the runner and sends one line on the standard input.
// There a secret is in no file, no environment and no list of programs.
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

export interface ByApp {
  /** New at every start. The server and the runner answer nothing without it. */
  secret: string;
  /** The address of the local server. */
  server: string;
  /** The test keys that the app handed over for one of its apps. */
  keys: (appId: string) => TestKey[];
}

/** A key for a service that is only tried. It is in memory and nowhere else. */
export interface TestKey {
  name: string;
  value: string;
  /** The one address it may be used at. */
  host?: string;
}

const host = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** Takes a later line of the app, with the keys of one of its apps. */
function keysIn(line: string, into: Map<string, TestKey[]>) {
  let given: { app?: unknown; values?: unknown } | undefined;
  try {
    given = JSON.parse(line)?.keys;
  } catch {
    // The message of the parser would quote the line.
  }
  if (typeof given?.app !== "string" || !Array.isArray(given.values)) return;
  into.set(
    given.app,
    given.values.flatMap((one: Partial<TestKey> | null) =>
      typeof one?.name === "string" && typeof one.value === "string"
        ? [
            {
              name: one.name,
              value: one.value,
              ...(typeof one.host === "string" && host.test(one.host)
                ? { host: one.host }
                : {}),
            },
          ]
        : [],
    ),
  );
}

/** Reads the line. `gone` is called when the app has ended, also by a crash. */
export async function startedByApp(
  input: Readable,
  gone: () => void,
): Promise<ByApp> {
  const lines = createInterface({ input });
  lines.once("close", gone);
  const line = await new Promise<string>((found, failed) => {
    lines.once("line", found);
    lines.once("close", () => failed(new Error("The app sent no line.")));
  });
  const keys = new Map<string, TestKey[]>();
  lines.on("line", (later) => keysIn(later, keys));
  let app: Partial<ByApp> = {};
  try {
    app = JSON.parse(line);
  } catch {
    // The message of the parser would quote the line.
  }
  const { secret, server } = app;
  if (typeof secret !== "string" || !/^[\w-]{32,}$/.test(secret))
    throw new Error("The first line of the app has no secret.");
  if (!server || !/^http:\/\/127\.0\.0\.1:\d+$/.test(server))
    throw new Error("The first line of the app has no server.");
  return { secret, server, keys: (appId) => keys.get(appId) ?? [] };
}
