// Answers messages with the coding tools of this computer.
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ByApp } from "../by-app.ts";
import { createTools, createToolsHere } from "../jobs/index.ts";
import { createAnswers } from "./answers.ts";
import { createMessageClient } from "./client.ts";
import { type Answering, versions } from "./runner.ts";
import { createThink } from "./think.ts";

// It takes no jobs: work begins when a repository can be connected.
export async function startAnswers(
  app: ByApp,
  data: string,
): Promise<Answering> {
  const env = process.env;
  const log = (text: string) => console.error(text);
  await mkdir(data, { recursive: true, mode: 0o700 });
  const { providers, tools } = createTools({ data, env });
  // What a killed runner left behind.
  await tools.endLeft();
  await rm(join(data, "chats"), { recursive: true, force: true });
  const answers = createAnswers({
    server: createMessageClient({
      url: app.server,
      session: async () => app.secret,
      versions,
    }),
    tools: createToolsHere(providers, { usedUp: () => false, log }),
    think: createThink({ tools, data, env }),
    log,
  });
  return {
    async close() {
      await answers.close();
      await tools.endLeft();
    },
  };
}
