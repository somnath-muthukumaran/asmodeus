// Databases that are made for one run and thrown away with it. Only what
// carries the label of this runner is ever stopped or removed.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const image = "postgres:17-alpine";
export const labelData = "io.asmodeus.data";
export const labelRun = "io.asmodeus.run";
export const noDocker = "Postgres needs Docker on this computer.";

function docker(
  env: NodeJS.ProcessEnv,
  args: string[],
  options: { input?: string; limit?: number } = {},
) {
  return new Promise<string>((done, failed) => {
    const child = execFile(
      "docker",
      args,
      { env, timeout: options.limit ?? 60_000 },
      (error, output, problem) =>
        error
          ? failed(
              new Error(
                `Docker could not do “${args[0]}”: ${problem.trim() || error.message}`,
              ),
            )
          : done(output.trim()),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(options.input ?? "");
  });
}

export const hasDocker = (env: NodeJS.ProcessEnv) =>
  docker(env, ["version", "--format", "{{.Server.Version}}"], {
    limit: 15_000,
  }).then(
    () => true,
    () => false,
  );

/**
 * One server for a run, with a database and an owner for each name. No owner is
 * a superuser, who could start programs in the container.
 */
export async function startPostgres(options: {
  env: NodeJS.ProcessEnv;
  data: string;
  run: string;
  /** A folder of the runner that no program of the app can read. */
  dir: string;
  names: string[];
  limit: number;
}) {
  const { env, data, run, dir, names, limit } = options;
  const until = Date.now() + limit;
  const secret = () => randomBytes(24).toString("hex");
  const file = join(dir, "postgres.env");
  await writeFile(file, `POSTGRES_PASSWORD=${secret()}\n`, { mode: 0o600 });
  let id: string;
  try {
    id = await docker(
      env,
      [
        "run",
        "--detach",
        "--rm",
        "--label",
        `${labelData}=${data}`,
        "--label",
        `${labelRun}=${run}`,
        "--publish",
        "127.0.0.1::5432",
        "--tmpfs",
        "/var/lib/postgresql/data",
        "--env-file",
        file,
        image,
      ],
      { limit },
    );
  } finally {
    await rm(file, { force: true });
  }
  // Over the network, because the server that sets itself up does not listen.
  for (;;) {
    try {
      await docker(env, [
        "exec",
        id,
        "pg_isready",
        "-h",
        "127.0.0.1",
        "-U",
        "postgres",
      ]);
      break;
    } catch (error) {
      if (Date.now() > until) throw error;
      await new Promise((done) => setTimeout(done, 200));
    }
  }
  const port = Number(
    (await docker(env, ["port", id, "5432/tcp"])).split(":").pop(),
  );
  const roles = names.map((name, i) => ({
    name,
    role: `app${i + 1}`,
    password: secret(),
  }));
  await docker(
    env,
    ["exec", "-i", id, "psql", "-q", "-U", "postgres", "-v", "ON_ERROR_STOP=1"],
    {
      input: roles
        .map(
          ({ role, password }) =>
            `create role ${role} login password '${password}' nosuperuser nocreatedb nocreaterole;\n` +
            `create database ${role} owner ${role};\n` +
            `revoke connect, temporary on database ${role} from public;\n`,
        )
        .join(""),
    },
  ).catch((error: Error) => {
    // Postgres repeats the line that it could not do.
    throw new Error(error.message.replace(/password '\w+'/g, "password"));
  });
  return {
    port,
    passwords: roles.map((r) => r.password),
    addresses: new Map(
      roles.map(({ name, role, password }) => [
        name,
        `postgres://${role}:${password}@127.0.0.1:${port}/${role}`,
      ]),
    ),
  };
}

/** Removes the containers of one run, or all that this data folder made. */
export async function removeContainers(
  env: NodeJS.ProcessEnv,
  data: string,
  run?: string,
) {
  const list = () =>
    docker(env, [
      "ps",
      "--all",
      "--quiet",
      "--filter",
      `label=${labelData}=${data}`,
      ...(run ? ["--filter", `label=${labelRun}=${run}`] : []),
    ]).then((text) => text.split("\n").filter(Boolean));
  for (let round = 0; round < 50; round++) {
    const ids = await list();
    if (ids.length === 0) return;
    // One that is already on its way out answers with an error.
    await docker(env, ["rm", "--force", "--volumes", ...ids]).catch(() => {});
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("A database of this run could not be removed.");
}
