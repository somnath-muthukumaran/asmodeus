// Answers messages with the coding tools of this computer.
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ToolCheckResult } from "@asmodeus/contracts";
import type { ByApp } from "../by-app.ts";
import { createTools, createToolsHere } from "../jobs/index.ts";
import {
  installSteps,
  signInCommands,
  type ToolKey,
  type ToolState,
  toolKeys,
} from "../providers/index.ts";
import { createAnswers } from "./answers.ts";
import { createChecks } from "./checks.ts";
import { createMessageClient } from "./client.ts";
import { type Answering, versions } from "./runner.ts";
import { createThink } from "./think.ts";

/** What the person is told about a tool, with all they can do about it. */
export function resultOf(tool: ToolKey, state: ToolState): ToolCheckResult {
  const version = "version" in state && { version: state.version };
  switch (state.state) {
    case "works": {
      const models = state.models.map(({ name }) => name);
      return { found: "works", ...version, models };
    }
    case "not_installed":
      return {
        found: "not_installed",
        commands: [...installSteps[tool], signInCommands[tool]],
      };
    case "needs_sign_in":
      return { found: "needs_sign_in", ...version, commands: [state.command] };
    case "failed":
      return {
        found: "failed",
        ...(state.version && { version: state.version }),
        reason: state.reason,
        ...(state.command && { commands: [state.command] }),
        ...(state.why && { why: state.why }),
      };
  }
}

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
  const server = createMessageClient({
    url: app.server,
    session: async () => app.secret,
    versions,
  });
  const checks = createChecks({
    server,
    check: async (tool) => {
      const key = toolKeys.find((one) => one === tool);
      return key
        ? resultOf(key, await providers.check(key))
        : { found: "failed", reason: "This runner does not know the tool." };
    },
    log,
  });
  const answers = createAnswers({
    server,
    tools: createToolsHere(providers, { usedUp: () => false, log }),
    think: createThink({ tools, data, env }),
    log,
  });
  return {
    async close() {
      await Promise.all([answers.close(), checks.close()]);
      await tools.endLeft();
    },
  };
}
