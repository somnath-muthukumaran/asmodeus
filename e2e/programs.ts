// The programs that the tests and `pnpm sample` start.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer as listener } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createServer as createVite } from "vite";

const serverSource = join(import.meta.dirname, "../apps/server");
const desktop = join(import.meta.dirname, "../apps/desktop");

export const names = [
  "niklaus",
  "priya",
  "ishaan",
  "sana",
  "rahul",
  "kavya",
  "meera",
] as const;
export type Name = (typeof names)[number];
export type People = Partial<Record<Name, { id: string; session: string }>>;

export const newFolder = (what: string) =>
  mkdtempSync(join(tmpdir(), `asmodeus-${what}-`));

/** Builds the server and the program that fills sample data. */
export function buildPrograms(into: string) {
  for (const [name, from] of [
    ["server", "."],
    ["fill", "./dev"],
  ] as const)
    execFileSync("go", ["build", "-o", join(into, name), from], {
      cwd: serverSource,
      stdio: "inherit",
    });
}

/** Fills an empty folder and says who is in it. */
export function fill(programs: string, folder: string, alone: boolean): People {
  const file = join(folder, "people.json");
  const args = ["fill", "--data", join(folder, "data"), "--people", file];
  if (alone) args.push("--alone");
  execFileSync(join(programs, "fill"), args, { stdio: "inherit" });
  return JSON.parse(readFileSync(file, "utf8")) as People;
}

/**
 * Starts the built server as the desktop app does. It ends when this program
 * does, because it ends with its standard input.
 */
export async function startServer(
  programs: string,
  data: string,
  secret: string,
  origin: string,
  {
    address = "127.0.0.1:0",
    team,
    kept,
    home,
    session,
    moved,
  }: {
    address?: string;
    /** The address of a team server, to which this one passes everything on. */
    team?: string;
    /** The session there that was kept, and the folder without a team server. */
    kept?: string;
    home?: string;
    /** Hears of a new session, as the desktop app does. */
    session?: (session: string) => void;
    /** Hears that the data went to a team server. */
    moved?: (address: string, session: string) => void;
  } = {},
) {
  const child: ChildProcess = spawn(join(programs, "server"), ["--app"], {
    env: {
      ...process.env,
      ASMODEUS_DATA: data,
      ASMODEUS_ADDRESS: address,
    },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const gone = new Promise<void>((done) => child.once("exit", () => done()));
  child.stdin?.write(
    `${JSON.stringify({ secret, origin, ...(team && { team: { address: team, session: kept, home } }) })}\n`,
  );
  const lines = createInterface({
    input: child.stdout as NodeJS.ReadableStream,
  });
  const url = await new Promise<string>((found, failed) => {
    lines.on("line", (line) => {
      const match = /listening on (\S+)/.exec(line);
      if (match?.[1]) found(match[1]);
      const signedIn = /^Session (\S+)$/.exec(line)?.[1];
      if (signedIn) session?.(signedIn);
      const [, to, there] = /^Moved (\S+) (\S+)$/.exec(line) ?? [];
      if (to && there) moved?.(to, there);
    });
    void gone.then(() => failed(new Error("The server did not start.")));
  });
  return {
    url,
    async stop() {
      child.stdin?.end();
      const late = setTimeout(() => child.kill("SIGKILL"), 5000);
      await gone;
      clearTimeout(late);
    },
  };
}

/** A mail server that only listens, and keeps what it got. */
export async function startMail() {
  const mails: string[] = [];
  const server = listener((line) => {
    let body: string[] | undefined;
    const say = (text: string) => line.write(`${text}\r\n`);
    say("220 hello");
    createInterface({ input: line }).on("line", (text) => {
      if (body) {
        if (text !== ".") return void body.push(text);
        mails.push(body.join("\n"));
        body = undefined;
        return void say("250 taken");
      }
      if (text === "DATA") {
        body = [];
        say("354 go on");
      } else if (text === "QUIT") {
        say("221 bye");
        line.end();
      } else say("250 fine");
    });
    line.on("error", () => {});
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  return {
    address: `127.0.0.1:${port}`,
    mails,
    stop: () => new Promise((done) => server.close(done)),
  };
}

export const freePort = () =>
  new Promise<number>((found) => {
    const one = listener().listen(0, "127.0.0.1", () => {
      const { port } = one.address() as { port: number };
      one.close(() => found(port));
    });
  });

/** Serves the pages of the app, from their source. */
export async function servePages() {
  const port = await freePort();
  const vite = await createVite({
    root: desktop,
    configFile: join(desktop, "vite.config.ts"),
    logLevel: "error",
    server: { host: "127.0.0.1", port, strictPort: true },
  });
  await vite.listen();
  return { url: `http://127.0.0.1:${port}`, stop: () => vite.close() };
}
