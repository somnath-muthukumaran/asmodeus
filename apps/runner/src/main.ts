import { runRunner } from "./chat/runner.ts";

await runRunner(async (app, data) => {
  // Loaded only now: without the app nothing of the coding tools is needed.
  const { startAnswers } = await import("./chat/start.ts");
  return startAnswers(app, data);
});
