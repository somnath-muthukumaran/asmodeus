// Connects code, takes jobs and answers messages with the coding tools of this
// computer.
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ToolCheckResult } from "@asmodeus/contracts";
import type { ByApp } from "../by-app.ts";
import { createDesigns } from "../connect/designs.ts";
import { createFiling } from "../connect/filing.ts";
import { createConnector } from "../connect/index.ts";
import { createTools, createToolsHere } from "../jobs/index.ts";
import { createOpener } from "../opening/index.ts";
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
import { createTell, startJobs } from "./jobs.ts";
import { createReach } from "./reach.ts";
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

export async function startAnswers(
  app: ByApp,
  data: string,
): Promise<Answering> {
  const env = process.env;
  const log = (text: string) => console.error(text);
  await mkdir(data, { recursive: true, mode: 0o700 });
  // One of each for jobs, checks and answers.
  const made = createTools({ data, env });
  const { providers, tools } = made;
  // What a killed runner left behind.
  await tools.endLeft();
  await rm(join(data, "chats"), { recursive: true, force: true });
  const server = createMessageClient({
    url: app.server,
    session: async () => app.secret,
    versions,
  });
  const jobs = await startJobs({ app, data, env, server, made, log }).catch(
    () => {
      log("No jobs can be worked on.");
      return undefined;
    },
  );
  const toolsHere =
    jobs?.toolsHere ??
    createToolsHere(providers, {
      usedUntil: () => undefined,
      log,
      onlyAsked: true,
    });
  const told = createTell({
    server,
    tools: toolsHere,
    unreachable: createReach({ env, repositories: server.repositories }),
    log,
  });
  const connector = await createConnector({
    data: join(data, "connect"),
    env,
    server,
    log,
  });
  const filing = createFiling({
    data: join(data, "connect"),
    ...(env.PATH ? { path: env.PATH } : {}),
    server,
    log,
  });
  const designs = createDesigns({
    data: join(data, "connect"),
    ...(env.PATH ? { path: env.PATH } : {}),
    server,
    log,
  });
  const opener = await createOpener({
    data,
    env,
    server,
    log,
    keys: app.keys,
  });
  const checks = createChecks({
    server: {
      toolsToCheck: server.toolsToCheck,
      async toolChecked(tool, result) {
        await server.toolChecked(tool, result);
        void told.tell();
      },
    },
    check: async (tool) => {
      const key = toolKeys.find((one) => one === tool);
      if (!key)
        return {
          found: "failed",
          reason: "This runner does not know the tool.",
        };
      const state = await providers.check(key);
      toolsHere.forget(key);
      return resultOf(key, state);
    },
    log,
  });
  const answers = createAnswers({
    server,
    tools: toolsHere,
    think: createThink({ tools, data, env }),
    log,
  });
  return {
    async close() {
      await Promise.all([
        answers.close(),
        checks.close(),
        connector.close(),
        designs.close(),
        filing.close(),
        opener.close(),
        told.close(),
        jobs?.close(),
      ]);
      await tools.endLeft();
    },
  };
}
