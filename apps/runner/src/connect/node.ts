// How a project of Node installs, tests and starts in a closed space. It is a
// fresh checkout, the registries are only reached while it installs, and a
// program listens on the port it is given.
import type { Files } from "./detect.ts";
import type { Recipe } from "./recipes.ts";

interface Manifest {
  name?: string;
  main?: string;
  bin?: string | Record<string, string>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  workspaces?: unknown;
  packageManager?: string;
  devEngines?: { packageManager?: { name?: string; version?: string } };
  engines?: { node?: string };
}

export async function manifest(files: Files, path = "package.json") {
  try {
    const found = JSON.parse((await files.read(path)) ?? "");
    return found && typeof found === "object" ? (found as Manifest) : undefined;
  } catch {
    return undefined;
  }
}

/** Where a package manager other than npm is put, inside the closed space. */
const own = 'PATH="$HOME/.tools/bin:$PATH"';
const put = (what: string) =>
  `npm install --global --prefix "$HOME/.tools" --no-audit --no-fund ${what}`;

async function packageManager(files: Files, root: Manifest) {
  const has = (path: string) => files.paths.includes(path);
  const [named = "", version = ""] =
    (root.packageManager ?? "").split("+")[0]?.split("@") ?? [];
  const wanted = named || root.devEngines?.packageManager?.name;
  const lock = has("pnpm-lock.yaml")
    ? "pnpm"
    : has("yarn.lock")
      ? "yarn"
      : has("bun.lock") || has("bun.lockb")
        ? "bun"
        : has("package-lock.json") || has("npm-shrinkwrap.json")
          ? "npm"
          : undefined;
  const name = lock ?? wanted ?? "npm";
  const exact =
    /^\d+\.\d+\.\d+[\w.-]*$/.test(version) && named === name ? version : "";
  const run = (script: string, args = "") =>
    name === "npm"
      ? `npm run ${script}${args && ` -- ${args}`}`
      : name === "pnpm"
        ? // npm runs it without first looking at what is installed.
          `${own} npm_config_verify_deps_before_run=false npm run ${script}${args && ` -- ${args}`}`
        : `${own} ${name} run ${script}${args && ` ${args}`}`;
  const plain = (script: string) => `${name} run ${script}`;
  let install: string;
  if (name === "pnpm") {
    const file = (await files.read("pnpm-lock.yaml")) ?? "";
    const at = /lockfileVersion:\s*'?(\d+)/.exec(file)?.[1];
    const major = at === "5" ? "7" : at === "6" ? "8" : "10";
    install = `${put(`pnpm@${exact || major}`)} && ${own} pnpm install ${lock ? "--frozen-lockfile" : "--no-frozen-lockfile"} --ignore-scripts`;
  } else if (name === "yarn") {
    const berry = has(".yarnrc.yml") || /^([2-9]|\d\d)\./.test(exact);
    install = berry
      ? `${put(`@yarnpkg/cli-dist@${exact || "4"}`)} && ${own} YARN_HTTPS_PROXY="$HTTPS_PROXY" YARN_HTTP_PROXY="$HTTP_PROXY" YARN_ENABLE_SCRIPTS=false yarn install${lock ? " --immutable" : ""}`
      : `${put(`yarn@${exact || "1"}`)} && ${own} yarn install ${lock ? "--frozen-lockfile " : ""}--ignore-scripts --non-interactive`;
  } else if (name === "bun")
    install = `${put(`bun@${exact || "1"}`)} && ${own} bun install ${lock ? "--frozen-lockfile " : ""}--ignore-scripts`;
  else
    install = `npm ${lock ? "ci" : "install"} --ignore-scripts --no-audit --no-fund`;
  return { name, install, run, plain };
}

interface Framework {
  is: RegExp;
  /** Added to the script, so that it takes the port it is given. */
  args?: string;
}
const end = /(?=\s*($|--?\w|&|\||;))/.source;
const frameworks: Framework[] = [
  { is: /\bnext(\s+dev)?(?=\s*($|--?\w|&))/, args: "--port {port}" },
  {
    is: /\b(nuxt|nuxi)\s+dev\b|\bnuxt(?=\s*($|--?\w|&))/,
    args: "--port {port}",
  },
  { is: /\bastro\s+dev\b/, args: "--port {port}" },
  { is: /\bvitepress(\s+(dev|serve))?\b(?!\s+build)/, args: "--port {port}" },
  { is: /\b(react-router\s+dev|remix\s+vite:dev)\b/, args: "--port {port}" },
  {
    is: new RegExp(`\\bvite(\\s+(dev|serve))?${end}`),
    args: "--port {port} --strictPort",
  },
  {
    is: /\b(ng\s+serve|webpack\s+serve|webpack-dev-server|vue-cli-service\s+serve)\b/,
    args: "--port {port}",
  },
  // These read PORT.
  { is: /\b(react-scripts\s+start|remix\s+dev)\b/ },
];
const servers = [
  "express",
  "fastify",
  "koa",
  "@hapi/hapi",
  "@nestjs/core",
  "hono",
  "restify",
  "polka",
];
const browsers = /\b(playwright|cypress|test:e2e|wdio)\b/;

/** The first script that starts a framework. */
function framework(scripts: Record<string, string>) {
  for (const name of [
    "dev",
    "start",
    "serve",
    "start:dev",
    "develop",
    "docs:dev",
  ]) {
    const script = scripts[name];
    const found = script && frameworks.find((f) => f.is.test(script));
    if (found)
      return {
        name,
        args: found.args ?? "",
        next: /\bnext(?!\s+(start|build))/.test(script),
      };
  }
  return undefined;
}

/**
 * From version 16 on, Next.js learns of changes from events of the Mac, which a
 * closed space does not have, and it ends without them. With webpack it does not
 * need them, and neither when the app itself says how often to look.
 */
async function withoutEvents(files: Files, own: Manifest, folder = "") {
  const version = own.dependencies?.next ?? own.devDependencies?.next;
  if (!version) return "";
  const major = /\d+/.exec(version)?.[0];
  if (major && Number(major) < 16) return "";
  if (/--(webpack|turbo(pack)?)\b/.test(own.scripts?.dev ?? "")) return "";
  for (const end of ["ts", "js", "mjs"]) {
    const config = await files.read(`${folder}next.config.${end}`);
    if (config?.includes("pollIntervalMs")) return "";
  }
  return "--webpack ";
}

const entries = [
  "server.js",
  "index.js",
  "app.js",
  "src/server.js",
  "src/index.js",
];

/** Whether the file that starts opens a server without a framework. */
async function listens(files: Files, scripts: Record<string, string>) {
  const named = Object.values(scripts).flatMap(
    (script) => /^node\s+(?:--\S+\s+)*([\w./-]+)$/.exec(script)?.[1] ?? [],
  );
  for (const path of [...named, ...entries]) {
    const file = path.replace(/^\.\//, "");
    if (!files.paths.includes(file)) continue;
    const text = (await files.read(file)) ?? "";
    if (/\bcreateServer\(/.test(text) && /\.listen\(/.test(text)) return true;
  }
  return false;
}

export async function nodeRecipe(files: Files): Promise<Recipe | undefined> {
  const root = await manifest(files);
  if (!root) return undefined;
  const scripts = root.scripts ?? {};
  const deps = { ...root.dependencies, ...root.devDependencies };
  const pm = await packageManager(files, root);
  const least = />=?\s*(\d+)/.exec(root.engines?.node ?? "")?.[1];
  const needs: Recipe["needs"] = [
    { tool: "node", ...(least ? { version: least } : {}) },
  ];

  const inner: string[] = [];
  for (const path of files.paths)
    if (
      /^([\w.-]+\/){1,2}package\.json$/.test(path) &&
      !/(^|\/)(examples?|test|fixtures|playground|docs)\//.test(path)
    )
      inner.push(path);
  const spaces =
    Boolean(root.workspaces) ||
    /^packages:/m.test((await files.read("pnpm-workspace.yaml")) ?? "");

  const install = [pm.install];
  const after = scripts.postinstall ?? scripts.prepare ?? "";
  const prepares =
    /\b(nuxi? prepare|nuxt prepare|svelte-kit sync|prisma generate|astro sync)\b/;
  if (prepares.test(after))
    install.push(pm.run(scripts.postinstall ? "postinstall" : "prepare"));
  else if (deps.prisma) install.push("npx --no-install prisma generate");

  // The test script, but not one that needs a browser or that only says no.
  const unit = ["test:unit", "test:ci", "test:run"].find((n) => scripts[n]);
  let test =
    scripts.test && !/no test specified/.test(scripts.test) ? "test" : unit;
  if (test === "test") {
    const script = scripts.test as string;
    if (unit && (browsers.test(script) || /--watch(All)?(?!\S)/.test(script)))
      test = unit;
    else if (browsers.test(script)) test = undefined;
  }
  const tests = files.paths.some((p) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(p));
  const testCommand = test
    ? test === "test" && pm.name === "npm"
      ? "npm test"
      : pm.run(test)
    : deps.vitest && tests
      ? "npx --no-install vitest run"
      : undefined;
  const build = scripts.build ? pm.run("build") : undefined;
  // Packages of one repository import each other as they were built.
  const needsBuild = spaces && inner.length && build && testCommand;

  let kind: Recipe["run"]["kind"] = "tests_only";
  let start: string | undefined;
  let shown: string | undefined;
  const found = framework(scripts);
  const server =
    servers.some((name) => root.dependencies?.[name]) ||
    (await listens(files, scripts));
  if (found) {
    kind = "opens";
    const more = found.next ? await withoutEvents(files, root) : "";
    start = pm.run(found.name, `${more}${found.args}`);
    shown = pm.plain(found.name);
  } else if (spaces) {
    // The page of a repository with several packages.
    const order = ["web", "app", "site", "www", "frontend", "client"];
    const rank = (path: string) => {
      const at = order.indexOf(path.split("/").at(-2) as string);
      return at < 0 ? order.length : at;
    };
    for (const path of inner.sort((a, b) => rank(a) - rank(b))) {
      const own = (await manifest(files, path)) ?? {};
      const page = framework(own.scripts ?? {});
      if (!page) continue;
      const folder = path.slice(0, -"/package.json".length);
      if (!/^[\w./-]+$/.test(folder)) continue;
      kind = "opens";
      const more = page.next
        ? await withoutEvents(files, own, `${folder}/`)
        : "";
      start = `cd ${folder} && ${pm.run(page.name, `${more}${page.args}`)}`;
      shown = `cd ${folder} && ${pm.plain(page.name)}`;
      break;
    }
  }
  if (!start && server) {
    const name = ["dev", "start:dev", "start", "serve"].find((n) => scripts[n]);
    const file = entries.find((p) => files.paths.includes(p));
    if (name) {
      kind = "opens";
      start = pm.run(name);
      if (build && /\b(dist|build|out)\//.test(scripts[name] as string))
        start = `${build} && ${start}`;
      shown = pm.plain(name);
    } else if (file) {
      kind = "opens";
      start = shown = `node ${file}`;
    }
  }
  const bin =
    typeof root.bin === "string" ? root.bin : Object.values(root.bin ?? {})[0];
  if (!start && bin && /^[\w./-]+$/.test(bin)) {
    const file = bin.replace(/^\.\//, "");
    // What is not in Git is built first.
    if (files.paths.includes(file) || build) {
      kind = "command";
      start = `${files.paths.includes(file) ? "" : `${build} && `}node ${file} --help`;
      shown = `node ${file} --help`;
    }
  }

  return {
    needs,
    run: {
      kind,
      install: install.join(" && "),
      ...(build ? { build } : {}),
      ...(testCommand
        ? { test: needsBuild ? `${build} && ${testCommand}` : testCommand }
        : {}),
      ...(start ? { start } : {}),
      settings: [],
    },
    plain: {
      install: `${pm.name} install`,
      ...(build ? { build: pm.plain("build") } : {}),
      ...(testCommand
        ? { test: test ? pm.plain(test) : "npx vitest run" }
        : {}),
      ...(shown ? { start: shown } : {}),
    },
  };
}
