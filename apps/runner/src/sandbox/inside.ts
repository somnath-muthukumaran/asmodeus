// Runs inside the outer space on Linux, which has no network of its own. Joins
// ports in there with sockets of the runner, then starts the tool.
import { spawn } from "node:child_process";
import {
  connect,
  createServer,
  type ListenOptions,
  type NetConnectOpts,
} from "node:net";

interface Joined {
  port: number;
  socket: string;
}

const [, , joined, command, ...args] = process.argv;
const {
  out,
  into,
  back = [],
} = JSON.parse(joined as string) as {
  out: Joined[];
  into: Joined[];
  back?: Joined[];
};

const pass = (from: ListenOptions, to: NetConnectOpts) =>
  new Promise<void>((done, failed) => {
    const server = createServer((client) => {
      const other = connect(to);
      client.on("error", () => other.destroy());
      other.on("error", () => client.destroy());
      client.on("close", () => other.destroy());
      other.on("close", () => client.destroy());
      client.pipe(other);
      other.pipe(client);
    });
    server.on("error", failed);
    server.listen(from, done);
  });
const at = (port: number) => ({ host: "127.0.0.1", port });

// The other way round for the port of a running app: a line to the runner waits
// for each caller, so the runner never opens anything that this space has made.
// The first line is made when the app answers.
const local = (port: number) => ({
  host: "localhost",
  port,
  autoSelectFamily: true,
});
function answer({ port, socket }: Joined) {
  const line = connect({ path: socket });
  line.on("error", () => line.destroy());
  line.once("data", (first) => {
    line.pause();
    answer({ port, socket });
    const app = connect(local(port));
    app.on("error", () => line.destroy());
    line.on("close", () => app.destroy());
    app.on("close", () => line.destroy());
    app.write(first.subarray(1));
    line.pipe(app);
    app.pipe(line);
  });
}
function waitFor(joined: Joined) {
  const probe = connect(local(joined.port));
  probe.on("connect", () => {
    probe.destroy();
    answer(joined);
  });
  probe.on("error", () => setTimeout(waitFor, 50, joined));
}

await Promise.all([
  ...out.map(({ port, socket }) => pass(at(port), { path: socket })),
  ...into.map(({ port, socket }) => pass({ path: socket }, at(port))),
]);
for (const one of back) waitFor(one);
const tool = spawn(command as string, args, { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => tool.kill(signal));
tool.on("error", (error) => {
  process.stderr.write(`The tool was not started: ${error.message}\n`);
  process.exit(1);
});
tool.on("exit", (code) => process.exit(code ?? 1));
