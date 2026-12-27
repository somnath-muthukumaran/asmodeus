import type { AddressInfo } from "node:net";
import { startedByApp } from "./by-app.ts";
import { createRunnerServer } from "./server.ts";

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

end = () => {
  server.close();
  server.closeAllConnections();
  if (app) process.stdin.destroy();
};
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, end);
