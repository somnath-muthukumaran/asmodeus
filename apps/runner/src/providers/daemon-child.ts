// The library's service for one run, as a process of its own. It ends when the
// runner says so or is gone, and takes everything it started with it.
import {
  createPaseoDaemon,
  createRootLogger,
  hashDaemonPassword,
  loadConfig,
} from "@getpaseo/server";
import { below, kill } from "./processes.ts";

let daemon: Awaited<ReturnType<typeof createPaseoDaemon>> | undefined;
let ending = false;

async function end() {
  if (ending) return;
  ending = true;
  const started = below([process.pid]);
  await Promise.race([
    daemon?.stop().catch(() => {}),
    new Promise((done) => setTimeout(done, 3000)),
  ]);
  kill([...new Set([...started, ...below([process.pid])])]);
  process.exit(0);
}

process.on("disconnect", end);
process.on("SIGTERM", end);
process.on("SIGINT", end);

process.once("message", async (message: { password: string }) => {
  try {
    const home = process.env.PASEO_HOME as string;
    const config = loadConfig(home, { env: { ...process.env } });
    config.auth = { password: hashDaemonPassword(message.password) };
    config.mcpEnabled = false;
    config.mcpInjectIntoAgents = false;
    const log = createRootLogger(
      { log: { level: "fatal" } },
      { paseoHome: home, file: false },
    );
    daemon = await createPaseoDaemon(config, log);
    await daemon.start();
    const target = daemon.getListenTarget();
    if (target?.type !== "tcp") throw new Error("No port was opened.");
    process.send?.({ port: target.port });
  } catch (error) {
    process.send?.({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
