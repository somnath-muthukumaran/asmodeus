// The life of the runner as a program: it listens, and ends with the app.
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { type ByApp, startedByApp } from "../by-app.ts";
import { createRunnerServer } from "../server.ts";

/** The base texts, skills and command rules that this runner knows. */
export const versions = { base: "1", skills: "1", rules: "1" };

export interface Answering {
  close(): Promise<void>;
}

/** `answer` is only called when the app started the runner and named its data. */
export async function runRunner(
  answer: (app: ByApp, data: string) => Promise<Answering>,
) {
  const host = "127.0.0.1";
  let end = (): void => process.exit();
  const app = process.argv.includes("--app")
    ? await startedByApp(process.stdin, () => end())
    : undefined;
  const server = createRunnerServer(app?.secret);

  server.listen(app ? 0 : 4701, host, () => {
    const { port } = server.address() as AddressInfo;
    console.log(`Runner listening on http://${host}:${port}`);
  });

  const data = process.env.ASMODEUS_DATA;
  const answering =
    app && data
      ? answer(app, join(data, "runner")).catch(() => {
          console.error("Messages cannot be answered.");
          return undefined;
        })
      : undefined;

  let ended = false;
  end = () => {
    if (ended) return;
    ended = true;
    server.close();
    server.closeAllConnections();
    if (app) process.stdin.destroy();
    void answering?.then((one) => one?.close()).finally(() => process.exit());
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, end);
}
