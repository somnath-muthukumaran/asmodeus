// Made-up material and a made-up server, for the tests of briefings.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  Document,
  Job,
  JobDelivery,
  JobMaterial,
  StageRun,
} from "@asmodeus/contracts";

const stored = { revision: 1, createdAt: "", updatedAt: "" };

export const document = (
  type: Document["type"],
  content: string,
  more: Partial<Document> = {},
): Document => ({
  ...stored,
  id: `${type}-1`,
  itemKind: "ticket",
  itemId: "t1",
  type,
  version: 1,
  file: `tickets/t1/${type}.md`,
  fingerprint: "f",
  state: "signed",
  facts: [],
  content,
  ...more,
});

const repository = (id: string, name: string) => ({
  ...stored,
  id,
  appId: "a1",
  name,
  place: "",
  mainBranch: "main",
  languages: ["TypeScript"],
  commands: {},
  protectedFiles: [],
});

export const material = (more: Partial<JobMaterial> = {}): JobMaterial => ({
  agent: "builder",
  tool: "claude",
  model: "made-up",
  effort: "medium",
  coveredByPlan: false,
  instructions: "SECRET-INSTRUCTIONS: you are the builder.",
  mode: "ask_first",
  toolRules: {
    internet: "registry",
    protectedFiles: [".env*"],
    commands: {
      run: ["npm test"],
      ask: ["npm install <new package>"],
      never: ["git push --force"],
    },
  },
  ticket: {
    ...stored,
    id: "t1",
    number: "TCK-1",
    appId: "a1",
    ownerId: "p",
    title: "Show the total on the invoice",
    kind: "feature",
    state: "in_build",
    parts: [],
    codeAuthorIds: [],
    covers: { points: [], screenIds: [] },
    needsIds: [],
    repositories: [
      { repositoryId: "r1", branch: "work/t1", merged: false },
      { repositoryId: "r2", branch: "work/t1", merged: false },
    ],
    risks: [],
    links: [],
    flags: [],
  } as unknown as NonNullable<JobMaterial["ticket"]>,
  checks: [
    {
      ...stored,
      id: "c1",
      number: "CHK-1",
      ticketId: "t1",
      text: "The total shows two decimals, also for 0.",
      state: "written",
    },
  ],
  documents: [document("requirements", "1. The invoice shows a total.")],
  stagesOff: [],
  agreements: [],
  repositories: [repository("r1", "web"), repository("r2", "api")],
  answers: [{ question: "Which currency?", answer: "Euro." }],
  wishes: [],
  knowledge: [
    { title: "Money", source: "Knowledge: Money", text: "Cents are integers." },
  ],
  outside: [],
  ...more,
});

export const job = (more: Partial<Job> = {}): Job => ({
  ...stored,
  id: "j1",
  stageRunId: "s1",
  size: "standard",
  delivery: 1,
  attempt: 1,
  crashes: 0,
  repositoryId: "r1",
  startCommits: [],
  versions: { base: "1", skills: "1", rules: "1" },
  failures: [],
  outOfDate: false,
  ...more,
});

export const stageRun = {
  ...stored,
  id: "s1",
  itemKind: "ticket",
  itemId: "t1",
  stage: "build",
} as unknown as StageRun;

export interface Sent {
  path: string;
  // biome-ignore lint/suspicious/noExplicitAny: whatever the runner sent
  body: any;
}

/** A server that gives out one job and keeps what comes back. */
export async function madeUpServer(
  given: JobDelivery,
  has: JobMaterial,
  /** The attached files, by the id of the attachment. */
  files: Record<string, string | Uint8Array> = {},
) {
  const sent: Sent[] = [];
  /** What the runner said about its tools. */
  const asked: unknown[] = [];
  const gotFiles: string[] = [];
  let taken = 0;
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => {
      text += chunk;
    });
    request.on("end", () => {
      const path = request.url as string;
      const answer = (body: unknown, status = 200) =>
        response.writeHead(status).end(JSON.stringify(body));
      if (path === "/jobs/take") {
        taken++;
        // A job that waited is given out again at once, as the real server does.
        const again =
          has.waits && sent.some((one) => one.path.endsWith("/broke-off"));
        if (taken > 1 && !again) response.writeHead(204).end();
        else answer(given);
        return;
      }
      if (path.includes("/file?")) {
        const id = path.split("attachmentId=")[1] as string;
        gotFiles.push(id);
        if (files[id] === undefined) answer({ code: "not_found" }, 404);
        else response.writeHead(200).end(files[id]);
      } else if (path.endsWith("/material")) {
        asked.push(JSON.parse(text));
        answer(has);
      } else if (path.endsWith("/renew"))
        answer({ job: given.job, paused: false });
      else {
        sent.push({ path, body: JSON.parse(text) });
        answer({ outOfDate: false });
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    sent,
    material: asked,
    gotFiles,
    of: (path: string) => sent.filter((one) => one.path.endsWith(path)),
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Two repositories of a made-up app, each with rules of its own. */
export async function repositories() {
  const root = await mkdtemp(join(tmpdir(), "brief-"));
  const make = async (name: string, files: Record<string, string>) => {
    const folder = join(root, name);
    await mkdir(folder);
    for (const [file, text] of Object.entries(files))
      await writeFile(join(folder, file), text);
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-C", folder, "-c", "user.name=T", "-c", "user.email=t@t", ...args],
        { encoding: "utf8" },
      ).trim();
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "Start");
    return { folder, commit: git("rev-parse", "HEAD") };
  };
  return {
    root,
    r1: await make("web", {
      "AGENTS.md": "Web rule: use the design parts.\n",
      "package.json": '{"dependencies":{"left":"1.0.0"}}',
    }),
    r2: await make("api", {
      "AGENTS.md": "Api rule: every route is tested.\n",
    }),
  };
}
