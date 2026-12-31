// Runs the app of one ticket, each repository in a closed space of its own, and
// takes all of it away again.
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  open as openFile,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { get } from "node:http";
import { connect } from "node:net";
import { basename, join } from "node:path";
import type { RunKind, RunPart, RunRecipe } from "@asmodeus/contracts";
import { givePorts } from "../sandbox/ports.ts";
import {
  createProgramSpace,
  endGroup,
  type How,
  type ProgramSpace,
} from "../sandbox/program.ts";
import { endAll } from "../sandbox/space.ts";
import {
  hasDocker,
  noDocker,
  removeContainers,
  startPostgres,
} from "./database.ts";
import { coverWith, createLog } from "./log.ts";
import { checkRecipe, looksLikeDatabase } from "./recipe.ts";
import { startStandIn } from "./standin.ts";

export type Step = "install" | "migrate" | "start" | "ready" | "tests";

const seconds = (n: number) => n * 1000;
const usual = {
  install: seconds(600),
  database: seconds(300),
  migrate: seconds(300),
  command: seconds(600),
  ready: seconds(120),
  tests: seconds(1800),
};
export type Limits = typeof usual;

export class DidNotStart extends Error {
  part: string;
  step: Step;
  /** The last lines of the log of that step. */
  lines: string[];
  constructor(part: string, step: Step, why: string, output: string) {
    const lines = output.split("\n").filter(Boolean).slice(-20);
    super(
      [`The app did not start. ${part}, at ${step}: ${why}`, ...lines].join(
        "\n",
      ),
    );
    this.part = part;
    this.step = step;
    this.lines = lines;
  }
}

export interface PartState {
  repositoryId: string;
  kind: RunKind;
  state: "not started" | "running" | "ended" | "done";
  address?: string;
  /** For a program that has ended. */
  code?: number;
  /** For a part that runs a command. */
  output?: string;
}

export interface TestResult {
  repositoryId: string;
  code: number;
  output: string;
}

export interface Running {
  /** Where the app is opened. */
  address?: string;
  /** Set when nothing was started and only the tests can run. */
  testsOnly?: { reason: string; settings: string[] };
  parts(): PartState[];
  log(): string;
  tests(): Promise<TestResult[]>;
  /** Ends what runs, and leaves the folders to be read. */
  halt(): Promise<void>;
  stop(): Promise<void>;
}

export interface Asked {
  recipe: RunRecipe;
  /**
   * A fresh folder for each repository, below the data folder. They belong to
   * the run from here on and go when it stops.
   */
  folders: Record<string, string>;
  /**
   * Descriptions of parts that are not run. They are answered from these, on
   * the port that the part would have.
   */
  standIns?: Record<string, Record<string, unknown>>;
  /**
   * Parts that are not run here, with the address where their test environment
   * answers. Only the parts that need one of them may reach its host.
   */
  elsewhere?: Record<string, string>;
  /** Values the person gave. */
  settings?: Record<string, string>;
  /** Values that are made here, such as where emails go. They are no secrets. */
  values?: Record<string, string>;
  /** Ports of this computer that each part may call besides its own. */
  ports?: number[];
  /** For a value the person gave: the one address outside it may be used at. */
  hosts?: Record<string, string>;
  /** Ends the programs at once, also while the app is still starting. */
  signal?: AbortSignal;
  /** Hears which step of a part begins. */
  at?: (step: "install" | "migrate" | "start", repositoryId: string) => void;
}

interface Part {
  part: RunPart;
  port: number;
  space: ProgramSpace;
  settings: Record<string, string>;
  env: Record<string, string>;
  database?: number;
  state: PartState;
}

export function createApps(options: {
  data: string;
  env: NodeJS.ProcessEnv;
  /** Folders of languages, such as the one Node is in. */
  toolchains?: string[];
  limits?: Partial<Limits>;
}) {
  const { env, toolchains = [] } = options;
  const limits = { ...usual, ...options.limits };
  const places = async () => {
    await mkdir(join(options.data, "apps"), { recursive: true, mode: 0o700 });
    const data = await realpath(options.data);
    return { data, apps: join(data, "apps") };
  };

  return {
    async open(asked: Asked): Promise<Running> {
      const { recipe, settings: given = {}, standIns = {} } = asked;
      const elsewhere = asked.elsewhere ?? {};
      const isElsewhere = (id: string) => Object.hasOwn(elsewhere, id);
      const isReal = (one: { repositoryId: string }) =>
        !Object.hasOwn(standIns, one.repositoryId) &&
        !isElsewhere(one.repositoryId);
      checkRecipe(recipe, Object.keys(asked.folders));
      const { data, apps } = await places();
      const folders = await ownFolders(asked, data, apps);
      const run = await mkdtemp(join(apps, "r-"));
      const id = basename(run);
      await writeFile(
        join(run, "folders"),
        JSON.stringify(Object.values(folders)),
      );

      const hidden = new Set(Object.values(given));
      const hide = coverWith(hidden);
      const log = createLog(hide);
      const parts: Part[] = [];
      const closers: (() => unknown)[] = [];
      let database: number | undefined;
      let stopping: Promise<void> | undefined;
      let stopped = false;

      const halt = () => {
        for (const one of parts) void one.space.end().catch(() => {});
      };
      asked.signal?.addEventListener("abort", halt, { once: true });

      const takeAway = async () => {
        stopped = true;
        await Promise.all(parts.map((one) => one.space.end()));
        for (const one of parts)
          if (one.state.state === "running") one.state.state = "ended";
        if (database !== undefined) await removeContainers(env, data, id);
        for (const close of closers.splice(0)) await close();
        for (const folder of Object.values(folders)) await remove(folder);
        await remove(run);
      };
      const stop = () => {
        stopping ??= takeAway().catch((error) => {
          // It can be tried again.
          stopping = undefined;
          throw error;
        });
        return stopping;
      };

      const command = (one: Part, text: string) =>
        text.replaceAll("{port}", String(one.port));
      const begin = async (
        one: Part,
        text: string,
        set: Record<string, string>,
        how: How,
      ) => {
        asked.signal?.throwIfAborted();
        const child = await one.space.start(command(one, text), set, how);
        // It was started while the others were being ended.
        if (asked.signal?.aborted) endGroup(child);
        return { child, ...log.follow(one.part.repositoryId, child) };
      };
      const reaches = (one: Part) => [
        ...(one.part.needs ?? [])
          .filter((need) => !isElsewhere(need.repositoryId))
          .map((need) => find(need.repositoryId).port),
        ...(one.database === undefined ? [] : [one.database]),
        ...(asked.ports ?? []),
      ];
      const hosts = (one: Part) => [
        ...new Set([
          ...Object.keys(one.settings).flatMap(
            (name) => asked.hosts?.[name] ?? [],
          ),
          ...(one.part.needs ?? [])
            .filter((need) => isElsewhere(need.repositoryId))
            .map(
              (need) =>
                new URL(elsewhere[need.repositoryId] as string).hostname,
            ),
        ]),
      ];
      const find = (id: string) =>
        parts.find((p) => p.part.repositoryId === id) as Part;
      /** Waits for a command to end. */
      const finish = async (
        one: Part,
        text: string,
        limit: number,
        set: Record<string, string>,
        how: How,
      ) => {
        const program = await begin(one, text, set, how);
        const code = await within(program.ended, limit);
        if (code === undefined) {
          program.note(`It did not finish within ${limit / 1000} seconds.`);
          // Only this command and its own, not an app that runs beside it.
          endGroup(program.child);
          await program.ended;
        }
        return {
          code: code ?? 124,
          finished: code !== undefined,
          output: program.output,
        };
      };
      const must = async (step: Step, ...given: Parameters<typeof finish>) => {
        const { code, finished, output } = await finish(...given);
        if (code !== 0)
          throw new DidNotStart(
            given[0].part.repositoryId,
            step,
            finished ? `It ended with code ${code}.` : "It took too long.",
            output(),
          );
      };

      try {
        // All ports are given before the first start, so that addresses are known.
        await mkdir(join(run, "spaces"));
        const shared = new Map<string, string>();
        for (const [i, part] of recipe.parts.entries()) {
          const ports = await givePorts();
          closers.push(ports.giveBack);
          const dir = join(run, "spaces", String(i));
          const tmp = join(run, `tmp${i}`);
          await mkdir(dir);
          await mkdir(tmp);
          const writable: string[] = [];
          const settings: Record<string, string> = {};
          for (const name of part.settings)
            if (Object.hasOwn(given, name))
              settings[name] = given[name] as string;
          const own: Record<string, string> = {};
          for (const name of part.settings)
            if (Object.hasOwn(asked.values ?? {}, name))
              own[name] = asked.values?.[name] as string;
          if (part.database?.kind === "sqlite") {
            const name = part.database.name ?? "app";
            let folder = shared.get(name);
            if (!folder) {
              folder = join(run, `db${shared.size}`);
              shared.set(name, folder);
              await mkdir(folder);
              await (await openFile(join(folder, "db.sqlite"), "w")).close();
            }
            writable.push(folder);
            own[part.database.setting] = join(folder, "db.sqlite");
          }
          const port = ports.ports[0] as number;
          const space = await createProgramSpace({
            dir,
            tmp,
            writable,
            toolchains,
            ports: ports.ports,
            folder: folders[part.repositoryId] as string,
          });
          parts.push({
            part,
            port,
            space,
            settings,
            env: own,
            state: {
              repositoryId: part.repositoryId,
              kind: part.kind,
              state: "not started",
              ...(part.kind === "opens"
                ? {
                    address: (
                      part.address ?? "http://localhost:{port}"
                    ).replaceAll("{port}", String(port)),
                  }
                : {}),
            },
          });
        }

        // What the person gave never stands where the run puts its own, and the
        // address of another database is not given to anything.
        const real = new Set<string>();
        for (const one of parts) {
          const replaced = [
            ...(one.part.needs ?? []).map((n) => n.setting),
            ...(one.part.database ? [one.part.database.setting] : []),
          ];
          for (const name of replaced) delete one.settings[name];
          for (const [name, value] of Object.entries(one.settings))
            if (looksLikeDatabase(value)) {
              real.add(name);
              delete one.settings[name];
            }
          for (const need of one.part.needs ?? [])
            one.env[need.setting] = isElsewhere(need.repositoryId)
              ? (elsewhere[need.repositoryId] as string)
              : (find(need.repositoryId).state.address as string);
        }
        let testsOnly: Running["testsOnly"];
        if (real.size > 0)
          testsOnly = {
            reason: `${[...real].join(", ")} holds the address of a database that cannot be replaced.`,
            settings: [...real],
          };

        // Installing gets no settings, because it can reach the registries.
        for (const one of parts)
          if (one.part.install && isReal(one.part)) {
            asked.at?.("install", one.part.repositoryId);
            await must(
              "install",
              one,
              one.part.install,
              limits.install,
              {},
              { registry: true },
            );
            // Also ends what was left with a way out.
            await one.space.end();
          }

        const postgres = parts.filter(
          (p) => p.part.database?.kind === "postgres" && isReal(p.part),
        );
        const without = new Set<Part>();
        if (postgres.length > 0 && !(await hasDocker(env))) {
          testsOnly = { reason: noDocker, settings: testsOnly?.settings ?? [] };
          for (const one of postgres) without.add(one);
        } else if (postgres.length > 0) {
          const names = [
            ...new Set(postgres.map((p) => p.part.database?.name ?? "app")),
          ];
          database = 0;
          const server = await startPostgres({
            env,
            data,
            run: id,
            dir: run,
            names,
            limit: limits.database,
          }).catch((error: Error) => {
            throw new DidNotStart(
              (postgres[0] as Part).part.repositoryId,
              "migrate",
              "The database did not start.",
              hide(error.message),
            );
          });
          database = server.port;
          for (const password of server.passwords) hidden.add(password);
          for (const one of postgres) {
            const { setting, name = "app" } = one.part.database as NonNullable<
              RunPart["database"]
            >;
            one.database = server.port;
            one.env[setting] = server.addresses.get(name) as string;
          }
        }
        const environment = (one: Part) => ({
          ...one.settings,
          ...one.env,
          PORT: String(one.port),
        });

        for (const one of parts) {
          const migrate = one.part.database?.migrate;
          if (migrate && !without.has(one) && isReal(one.part)) {
            asked.at?.("migrate", one.part.repositoryId);
            await must(
              "migrate",
              one,
              migrate,
              limits.migrate,
              environment(one),
              { reaches: reaches(one) },
            );
          }
        }

        for (const one of testsOnly ? [] : parts) {
          const { part, state } = one;
          if (part.kind === "tests_only") continue;
          if (isElsewhere(part.repositoryId)) {
            state.state = "running";
            continue;
          }
          if (!isReal(part)) {
            const description = standIns[part.repositoryId] ?? {};
            const answering = await startStandIn(description, one.port);
            closers.push(answering.close);
            state.state = "running";
            continue;
          }
          asked.at?.("start", part.repositoryId);
          if (part.kind === "command") {
            const result = await finish(
              one,
              part.start as string,
              limits.command,
              environment(one),
              { reaches: reaches(one), hosts: hosts(one) },
            );
            Object.assign(state, {
              state: "done",
              code: result.code,
              output: result.output(),
            });
            continue;
          }
          const program = await begin(
            one,
            part.start as string,
            environment(one),
            { reaches: reaches(one), hosts: hosts(one), listens: true },
          );
          state.state = "running";
          void program.ended.then((code) => {
            if (!stopped) Object.assign(state, { state: "ended", code });
          });
          const wanted = part.readyWhen && command(one, part.readyWhen);
          const ready = () =>
            !wanted
              ? answers(one.port)
              : wanted.startsWith("/")
                ? serves(one.port, wanted)
                : Promise.resolve(program.wrote(wanted));
          const until = Date.now() + limits.ready;
          let code: number | undefined;
          while (code === undefined && !(await ready())) {
            if (Date.now() > until)
              throw new DidNotStart(
                part.repositoryId,
                "ready",
                `It was not ready after ${limits.ready / 1000} seconds.`,
                program.output(),
              );
            code = await within(program.ended, 100);
          }
          if (code !== undefined)
            throw new DidNotStart(
              part.repositoryId,
              "start",
              `It ended with code ${code}.`,
              program.output(),
            );
        }

        const opens = testsOnly
          ? undefined
          : parts.findLast((p) => p.part.kind === "opens");
        return {
          ...(opens ? { address: opens.state.address as string } : {}),
          ...(testsOnly ? { testsOnly } : {}),
          parts: () => parts.map((p) => ({ ...p.state })),
          log: log.text,
          async tests() {
            const results: TestResult[] = [];
            for (const one of parts) {
              if (!one.part.tests || !isReal(one.part)) continue;
              if (stopped) throw new Error("The app was stopped.");
              const running = one.state.state === "running";
              const result = await finish(
                one,
                one.part.tests,
                limits.tests,
                environment(one),
                {
                  reaches: [...reaches(one), ...(running ? [one.port] : [])],
                },
              );
              results.push({
                repositoryId: one.part.repositoryId,
                code: result.code,
                output: result.output(),
              });
            }
            return results;
          },
          /** Ends what runs, and leaves the folders to be read. */
          async halt() {
            await Promise.all(parts.map((one) => one.space.end()));
          },
          stop,
        };
      } catch (error) {
        // What could not be removed is found again by the next runner.
        await stop().catch(() => {});
        throw error;
      }
    },

    /**
     * Ends and removes what a runner left behind that was killed. Called before
     * the first run.
     */
    async endLeft() {
      const { data, apps } = await places();
      for (const name of await readdir(apps)) {
        const run = join(apps, name);
        const spaces = join(run, "spaces");
        for (const space of await readdir(spaces).catch(() => [])) {
          const dir = join(spaces, space);
          const tmp = await readFile(join(dir, "home"), "utf8").catch(() => "");
          // Without the file nothing was started.
          if (tmp && (await exists(tmp))) await endAll(dir, tmp);
          for (const file of await readdir(dir))
            if (file.startsWith("sockets-"))
              await remove(await readFile(join(dir, file), "utf8"));
        }
        const folders = await readFile(join(run, "folders"), "utf8").catch(
          () => "[]",
        );
        for (const folder of JSON.parse(folders) as string[])
          if (folder.startsWith(`${data}/`)) await remove(folder);
        await remove(run);
      }
      if (await hasDocker(env)) await removeContainers(env, data);
    },
  };
}

/** The real paths of the folders, which go with the run and so must be its own. */
async function ownFolders(asked: Asked, data: string, apps: string) {
  const folders: Record<string, string> = {};
  const lies = (a: string, b: string) => `${a}/`.startsWith(`${b}/`);
  for (const { repositoryId } of asked.recipe.parts) {
    const folder = await realpath(asked.folders[repositoryId] as string);
    if (
      folder === data ||
      !lies(folder, data) ||
      lies(folder, apps) ||
      lies(apps, folder)
    )
      throw new Error(
        "A folder of a repository has to lie in the data folder of the runner.",
      );
    if (
      Object.values(folders).some(
        (other) => lies(folder, other) || lies(other, folder),
      )
    )
      throw new Error("The folders of a run must lie apart.");
    folders[repositoryId] = folder;
  }
  return folders;
}

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** Also removes what a program made read-only, such as a cache of Go. */
async function remove(path: string) {
  // Opened first: a removal that fails goes on in the background for a while.
  const open = async (folder: string): Promise<void> => {
    if (!(await lstat(folder).catch(() => undefined))?.isDirectory()) return;
    await chmod(folder, 0o700);
    for (const entry of await readdir(folder, { withFileTypes: true }))
      if (entry.isDirectory()) await open(join(folder, entry.name));
  };
  await open(path);
  await rm(path, { recursive: true, force: true });
}

export async function within<T>(wait: Promise<T>, limit: number) {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), limit);
  });
  try {
    return await Promise.race([wait, late]);
  } finally {
    clearTimeout(timer);
  }
}

const answers = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect({ host: "localhost", port, autoSelectFamily: true });
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });

const serves = (port: number, path: string) =>
  new Promise<boolean>((done) => {
    const request = get(
      { host: "localhost", port, path, timeout: 2000 },
      (response) => {
        response.destroy();
        done((response.statusCode ?? 500) < 400);
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => done(false));
    request.on("close", () => done(false));
  });
