import { createRunnerServer } from "./server.ts";

const host = "127.0.0.1";
const port = 4701;
const server = createRunnerServer();

server.listen(port, host, () => {
  console.log(`Runner listening on http://${host}:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close();
    server.closeAllConnections();
  });
}
