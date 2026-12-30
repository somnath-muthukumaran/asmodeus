// The runner of the sample: as the real one, but with made-up answers. It must
// not be able to start a coding tool, so it imports nothing that could.
import { createAnswers } from "../src/chat/answers.ts";
import { createMessageClient } from "../src/chat/client.ts";
import { runRunner, versions } from "../src/chat/runner.ts";
import { createMadeUp, madeUpTool } from "./made-up.ts";

await runRunner(async (app) =>
  createAnswers({
    server: createMessageClient({
      url: app.server,
      session: async () => app.secret,
      versions,
    }),
    tools: async () => [madeUpTool],
    think: createMadeUp(),
    log: (text) => console.error(text),
  }),
);
