// The two spaces on a Mac, written in the language of its built-in sandbox. The
// tool is in the outer one and can start nothing but itself and our shell. The
// shell moves every command into the inner one.
import { join } from "node:path";
import { expressions, foldersAbove } from "./protected.ts";
import type { CommandPlan, Plan } from "./types.ts";

const text = (value: string) => JSON.stringify(value);
const literal = (path: string) => `(literal ${text(path)})`;
const subpath = (path: string) => `(subpath ${text(path)})`;
const above = (path: string) => `(path-ancestors ${text(path)})`;
const local = (port: number) =>
  `(allow network-outbound (remote ip "localhost:${port}"))`;
const plain = (path: string) => path.replace(/[.+*?^${}()|[\]\\"]/g, "\\$&");
const regex = (root: string, rest: string) =>
  `(regex #"^${plain(root)}/${rest}$")`;

export const shells = ["bash", "zsh", "sh"];

const system = [
  "/usr",
  "/bin",
  "/sbin",
  "/System",
  "/Library/Developer",
  "/Library/Apple",
  "/Applications/Xcode.app/Contents",
  "/opt/homebrew",
  "/private/etc",
  "/dev",
  "/private/var/select",
  "/private/var/db/timezone",
];

function shared(plan: CommandPlan): string[] {
  const writes = [
    plan.tmp,
    ...(plan.writable ?? []),
    ...(plan.readsOutside || plan.writesNothing ? [] : [plan.folder]),
  ];
  const reads = [plan.folder, ...plan.readOnly, ...plan.toolchains];
  return [
    "(version 1)",
    "(deny default)",
    '(import "system.sb")',
    "(allow process-fork)",
    // Arguments and settings of other programs can hold secrets. It takes both
    // rules, here and below, and a session of its own for every space.
    "(deny process-info*)",
    "(allow process-info* (target same-sandbox))",
    "(allow signal (target same-sandbox))",
    "(allow sysctl-read)",
    '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
    "(allow pseudo-tty)",
    '(allow file-ioctl (regex #"^/dev/(tty|pty)"))',
    `(allow file-read* (literal "/") ${system.map(subpath).join(" ")} (literal "/private/var/db/xcode_select_link"))`,
    '(allow file-read-metadata (literal "/private") (literal "/private/tmp") (literal "/private/var") (literal "/tmp") (literal "/var") (literal "/etc") (literal "/Users") (literal "/opt") (literal "/Library") (literal "/Applications") (literal "/Applications/Xcode.app"))',
    '(allow file-write* (literal "/dev/null") (literal "/dev/tty"))',
    `(allow file-read* ${reads.map(subpath).join(" ")})`,
    `(allow file-read* file-write* ${writes.map(subpath).join(" ")})`,
    `(allow file-read-metadata ${[...reads, ...writes].map(above).join(" ")})`,
    // Servers of a test can also meet over a file of their own.
    `(allow network-bind network-outbound ${subpath(plan.tmp)})`,
  ];
}

/** Comes last, because the last rule that fits counts. */
function closed(plan: CommandPlan): string[] {
  const repositories = [plan.folder, ...plan.readOnly];
  const files = repositories.flatMap((root) =>
    expressions(plan.protectedFiles).map((e) => regex(root, e)),
  );
  const folders = foldersAbove(plan.protectedFiles).map((e) =>
    regex(plan.folder, e),
  );
  return [
    // A login shell would put the folders of the system first, and the Git that
    // is found there does not work in a space.
    '(deny file-read* file-test-existence process-exec* (literal "/usr/libexec/path_helper"))',
    `(deny file-write* ${literal(join(plan.folder, ".git"))} ${subpath(join(plan.folder, ".git"))})`,
    // Moving the folder itself would move it away from under its rules.
    `(deny file-write-unlink ${literal(plan.folder)})`,
    ...(files.length > 0
      ? [`(deny file-read-data file-read-xattr file-write* ${files.join(" ")})`]
      : []),
    ...(folders.length > 0
      ? [`(deny file-write-unlink ${folders.join(" ")})`]
      : []),
  ];
}

/**
 * The space for commands. It knows nothing of the tool or its sign-in.
 * `reaches` are ports of this computer it may call besides its own. Without a
 * port for the proxy it has no way out.
 */
export function innerProfile(
  plan: CommandPlan,
  reaches: number[] = [],
): string {
  return [
    ...shared(plan),
    "(allow process-exec*)",
    // The guard and what runs it, only to read.
    ...(plan.guarded
      ? [
          `(allow file-read* ${subpath(plan.guarded.folder)} ${literal(plan.guarded.node)})`,
          `(allow file-read-metadata ${above(plan.guarded.folder)} ${above(plan.guarded.node)})`,
        ]
      : []),
    ...(plan.commandProxy ? [local(plan.commandProxy)] : []),
    ...reaches.map(local),
    ...plan.ports.flatMap((port) => [
      local(port),
      `(allow network-bind network-inbound (local ip "localhost:${port}"))`,
    ]),
    ...closed(plan),
    "",
  ].join("\n");
}

/**
 * The space for the tool. `reaches` are ports of the runner it answers to,
 * `plugin` is a folder it reads.
 */
export function outerProfile(
  plan: Plan,
  reaches: number[] = [],
  plugin?: string,
): string {
  const own = shells.map((name) => literal(join(plan.dir, "bin", name)));
  const real = shells.flatMap((name) => [
    literal(`/bin/${name}`),
    literal(`/usr/bin/${name}`),
  ]);
  const signIn = plan.signIn?.files ?? [];
  return [
    ...shared(plan),
    `(allow file-read* ${subpath(join(plan.dir, "bin"))} ${plan.programs.map(literal).join(" ")})`,
    `(allow file-read* file-write* ${subpath(plan.home)})`,
    `(allow file-read-metadata ${[plan.home, plan.dir, ...plan.programs].map(above).join(" ")})`,
    `(allow process-exec ${plan.programs.map(literal).join(" ")})`,
    `(allow process-exec ${own.join(" ")} (with no-sandbox))`,
    // A tool that looks for its own shell has to find ours.
    `(deny file-read* ${real.join(" ")})`,
    ...(plugin
      ? [
          `(allow file-read* ${subpath(plugin)})`,
          `(allow file-read-metadata ${above(plugin)})`,
        ]
      : []),
    local(plan.toolProxy),
    ...reaches.map(local),
    '(allow network-bind network-inbound (local ip "localhost:*"))',
    ...signIn.flatMap(({ real: path, database }) => [
      `(allow file-read* file-write* ${database ? ["", "-wal", "-shm", "-journal"].map((end) => literal(path + end)).join(" ") : literal(path)})`,
      `(allow file-read-metadata ${above(path)})`,
    ]),
    ...(plan.signIn?.keychain
      ? [
          '(allow process-exec (literal "/usr/bin/security"))',
          '(allow mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))',
        ]
      : []),
    ...closed(plan),
    "",
  ].join("\n");
}
