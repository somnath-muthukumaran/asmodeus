// The desktop app starts the runner and sends one line on the standard input.
// There a secret is in no file, no environment and no list of programs.
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

export interface ByApp {
  /** New at every start. The server and the runner answer nothing without it. */
  secret: string;
  /** The address of the local server. */
  server: string;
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
  return { secret, server };
}
