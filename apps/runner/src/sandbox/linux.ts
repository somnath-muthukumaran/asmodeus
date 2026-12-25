// The two spaces on Linux, made with Bubblewrap. The tool is in the outer one,
// where every shell is replaced by a script that starts the inner one.
import { existsSync, lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Plan } from "./types.ts";

/** Where our own things are inside the outer space. */
export const own = "/run/asmodeus";
const realShells = ["bash", "dash", "zsh"].filter((name) =>
  existsSync(`/usr/bin/${name}`),
);

function system(): string[] {
  const args = ["--ro-bind", "/usr", "/usr"];
  for (const name of ["bin", "lib", "lib64", "sbin"]) {
    const path = `/${name}`;
    if (!existsSync(path)) continue;
    if (lstatSync(path).isSymbolicLink())
      args.push("--symlink", `usr/${name}`, path);
    else args.push("--ro-bind", path, path);
  }
  for (const name of [
    "ssl",
    "alternatives",
    "passwd",
    "group",
    "nsswitch.conf",
    "hosts",
    "ld.so.cache",
    "localtime",
    "java-17-openjdk",
    "java-21-openjdk",
    "maven",
  ])
    args.push("--ro-bind-try", `/etc/${name}`, `/etc/${name}`);
  return args;
}

const readable = (paths: string[]) =>
  paths.flatMap((path) => ["--ro-bind", path, path]);

function work(plan: Plan): string[] {
  const git = join(plan.folder, ".git");
  return [
    ...readable([...plan.toolchains, ...plan.readOnly]),
    plan.readsOutside ? "--ro-bind" : "--bind",
    plan.folder,
    plan.folder,
    ...(existsSync(git) ? ["--ro-bind", git, git] : []),
  ];
}

const variables = (env: Record<string, string>) =>
  Object.entries(env).flatMap(([name, value]) => ["--setenv", name, value]);

/** The space for commands. It is made from what the outer one can see. */
export function innerArgs(plan: Plan, env: Record<string, string>): string[] {
  return [
    "--unshare-user",
    "--unshare-pid",
    "--unshare-ipc",
    "--unshare-uts",
    "--die-with-parent",
    "--clearenv",
    ...system(),
    ...realShells.flatMap((name) => [
      "--ro-bind",
      `${own}/${name}`,
      `/usr/bin/${name}`,
    ]),
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    "--tmpfs",
    "/tmp",
    ...work(plan),
    "--bind",
    plan.tmp,
    plan.tmp,
    ...variables(env),
  ];
}

/** The folders between the one of the run and its protected files. */
function pinned(plan: Plan, hidden: string[]): string[] {
  if (plan.readsOutside) return [];
  const folders = new Set<string>();
  for (const path of hidden) {
    if (!path.startsWith(`${plan.folder}/`)) continue;
    for (let at = dirname(path); at !== plan.folder; at = dirname(at))
      folders.add(at);
  }
  // The outer ones first, so that they do not cover the inner ones.
  return [...folders].sort((a, b) => a.length - b.length);
}

export function outerArgs(options: {
  plan: Plan;
  /** Existing files and folders that are protected. */
  hidden: { path: string; folder: boolean }[];
  sockets: string;
  /** The program that joins the ports, and what runs it. */
  node: string;
  inside: string;
  env: Record<string, string>;
  plugin?: string;
}): string[] {
  const { plan, hidden, sockets, node, inside, env, plugin } = options;
  const enter = join(plan.dir, "enter");
  return [
    "--unshare-all",
    "--die-with-parent",
    "--clearenv",
    ...system(),
    ...realShells.flatMap((name) => [
      "--ro-bind",
      `/usr/bin/${name}`,
      `${own}/${name}`,
      "--ro-bind",
      enter,
      `/usr/bin/${name}`,
    ]),
    "--ro-bind",
    join(plan.dir, "inner.args"),
    `${own}/inner.args`,
    "--bind",
    sockets,
    `${own}/sockets`,
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    "--tmpfs",
    "/tmp",
    ...readable([node, inside, ...plan.programs, ...(plugin ? [plugin] : [])]),
    ...work(plan),
    "--bind",
    plan.home,
    plan.home,
    // A folder that is a mount of its own cannot be moved away.
    ...pinned(
      plan,
      hidden.map(({ path }) => path),
    ).flatMap((path) => ["--bind", path, path]),
    ...hidden.flatMap(({ path, folder }) =>
      folder
        ? ["--tmpfs", path, "--remount-ro", path]
        : ["--ro-bind", join(plan.dir, "blank"), path],
    ),
    ...(plan.signIn?.files ?? [])
      .filter((file) => existsSync(file.real))
      .flatMap((file) => {
        const real = file.database ? dirname(file.real) : file.real;
        const at = file.database ? real : join(plan.home, file.inHome);
        return ["--bind", real, at];
      }),
    ...variables(env),
    "--chdir",
    plan.folder,
  ];
}

/** Stands in place of every shell of the outer space. */
export const enterScript = `#!${own}/bash -p
case "\${0##*/}" in zsh) shell=zsh ;; sh | dash) shell=dash ;; *) shell=bash ;; esac
exec 9<${own}/inner.args || exit 126
exec /usr/bin/bwrap --args 9 --chdir "$(builtin pwd -P)" -- "/usr/bin/$shell" "$@"
`;
