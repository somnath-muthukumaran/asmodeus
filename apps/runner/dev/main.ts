// The runner of the sample: as the real one, but with made-up answers. It must
// not be able to start a coding tool, so it imports nothing that could.
import { createAnswers } from "../src/chat/answers.ts";
import { createChecks } from "../src/chat/checks.ts";
import { createMessageClient } from "../src/chat/client.ts";
import { runRunner, versions } from "../src/chat/runner.ts";
import { createConnect } from "../src/connect/loop.ts";
import { createServerClient } from "../src/jobs/server.ts";
import { createAtWork, readRuns } from "./at-work.ts";
import { createMadeUpChecks } from "./checks.ts";
import { createMadeUpHandle, madeUpToolsHere } from "./connect.ts";
import { createMadeUp, madeUpTool } from "./made-up.ts";

await runRunner(async (app) => {
  const log = (text: string) => console.error(text);
  const asked = {
    url: app.server,
    session: async () => app.secret,
    versions,
  };
  const server = createMessageClient(asked);
  const checks = createChecks({ server, check: createMadeUpChecks(), log });
  const connect = createConnect({
    server,
    handle: createMadeUpHandle(),
    log,
  });
  server
    .toolsHere(madeUpToolsHere)
    .catch(() => log("The made-up tools were not reported."));
  const answers = createAnswers({
    server,
    tools: async () => [madeUpTool],
    think: createMadeUp(),
    log,
  });
  const atWork = createAtWork({
    server: {
      ...createServerClient(asked),
      runs: () => readRuns(app.server, app.secret),
    },
    log,
  });
  return {
    close: async () => {
      await Promise.all([
        answers.close(),
        atWork.close(),
        checks.close(),
        connect.close(),
      ]);
    },
  };
});
