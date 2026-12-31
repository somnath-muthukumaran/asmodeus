// How a repository installs, tests and starts in a closed space, by what it is
// made of.
import type { FoundRun } from "@asmodeus/contracts";
import type { ToolName } from "../computer.ts";
import type { Files } from "./detect.ts";
import { manifest, nodeRecipe } from "./node.ts";
import { pythonRecipe } from "./python.ts";

export interface Recipe {
  run: FoundRun;
  /** The commands as a person types them, for the rules. */
  plain: Partial<Record<"install" | "build" | "test" | "start", string>>;
  needs: { tool: ToolName; version?: string }[];
}

const make = (
  kind: FoundRun["kind"],
  needs: Recipe["needs"],
  commands: Pick<FoundRun, "install" | "build" | "test" | "start">,
  plain: Recipe["plain"] = commands,
): Recipe => {
  const given = Object.fromEntries(
    Object.entries(commands).filter(([, value]) => value),
  );
  return { needs, plain, run: { kind, ...given, settings: [] } };
};

/** The first few files that hold what is looked for. */
async function holding(files: Files, is: RegExp, has: RegExp, most = 200) {
  const found: string[] = [];
  for (const path of files.paths.filter((p) => is.test(p)).slice(0, most))
    if (has.test((await files.read(path)) ?? "")) found.push(path);
  return found;
}

async function goRecipe(files: Files): Promise<Recipe | undefined> {
  const mod = await files.read("go.mod");
  if (mod === undefined) return undefined;
  const version = /^go\s+(\d+\.\d+)/m.exec(mod)?.[1];
  const needs: Recipe["needs"] = [
    { tool: "go", ...(version ? { version } : {}) },
  ];
  // A folder with a go.mod of its own is another module.
  const modules = files.paths
    .filter((p) => p.endsWith("/go.mod"))
    .map((p) => p.slice(0, -"go.mod".length));
  const here = {
    ...files,
    paths: files.paths.filter((p) => !modules.some((m) => p.startsWith(m))),
  };
  const mains = (
    await holding(
      here,
      /^(?!.*(_test\.go$|(^|\/)(_?examples?|tools|hack|scripts)\/)).*\.go$/,
      /^package main$[\s\S]*^func main\(\)/m,
    )
  ).map((path) => path.split("/").slice(0, -1).join("/"));
  const main = [...new Set(mains)].sort(
    (a, b) =>
      Number(b.startsWith("cmd/")) - Number(a.startsWith("cmd/")) ||
      Number(a !== "") - Number(b !== "") ||
      a.localeCompare(b),
  )[0];
  const test = files.paths.some((p) => p.endsWith("_test.go"))
    ? "go test ./..."
    : undefined;
  const commands = {
    install: "go mod download",
    build: "go build ./...",
    ...(test ? { test } : {}),
  };
  if (main === undefined || !/^[\w./-]*$/.test(main))
    return make("tests_only", needs, commands);
  const target = main ? `./${main}` : ".";
  const serves = (
    await holding(
      files,
      /^(?!.*_test\.go$).*\.go$/,
      /ListenAndServe|\.Listen\(|\.Run\(\s*("|:|addr)|gin\.(Default|New)\(|echo\.New\(|fiber\.New\(/,
    )
  ).length;
  if (!serves)
    return make("command", needs, {
      ...commands,
      start: `go run ${target} --help`,
    });
  const flags = await holding(
    files,
    /^(?!.*_test\.go$).*\.go$/,
    /flag\.\w+\([^)]*"(port|addr|listen|http)"/,
  );
  let flag = "";
  if (flags[0]) {
    const text = (await files.read(flags[0])) ?? "";
    const [, type, name] =
      /flag\.(\w+)\((?:&[\w.]+,\s*)?"(port|addr|listen|http)"/.exec(text) ?? [];
    if (name)
      flag =
        /Int|Uint/.test(type as string) || name === "port"
          ? ` -${name}={port}`
          : ` -${name}=localhost:{port}`;
  }
  return make("opens", needs, {
    ...commands,
    start: `go run ${target}${flag}`,
  });
}

const webCrates = /^\s*(axum|actix-web|rocket|warp|poem|salvo|tide)\b/m;

async function rustRecipe(files: Files): Promise<Recipe | undefined> {
  const cargo = await files.read("Cargo.toml");
  if (cargo === undefined) return undefined;
  const needs: Recipe["needs"] = [{ tool: "rust" }];
  const space = /^\[workspace\]/m.test(cargo) ? " --workspace" : "";
  const test = `cargo test${space} --offline`;
  const plain = { test: `cargo test${space}`, build: `cargo build${space}` };
  const program =
    files.paths.includes("src/main.rs") || /^\[\[bin\]\]/m.test(cargo);
  if (!program)
    return make("tests_only", needs, { install: "cargo fetch", test }, plain);
  const start = webCrates.test(cargo)
    ? "cargo run --offline"
    : "cargo run --offline -- --help";
  return make(
    webCrates.test(cargo) ? "opens" : "command",
    needs,
    // Built while it installs, so that the start does not wait for it.
    {
      install: "cargo fetch && cargo build",
      build: "cargo build --offline",
      test,
      start,
    },
    { ...plain, start: "cargo run" },
  );
}

/** Java asks for the way out in its own words. */
const javaProxy =
  // biome-ignore lint/suspicious/noTemplateCurlyInString: for the shell
  'export JAVA_TOOL_OPTIONS="-Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=${HTTPS_PROXY##*:}"';

async function javaRecipe(files: Files): Promise<Recipe | undefined> {
  const has = (p: string) => files.paths.includes(p);
  const pom = await files.read("pom.xml");
  const gradle =
    (await files.read("build.gradle")) ??
    (await files.read("build.gradle.kts"));
  const settings = has("settings.gradle") || has("settings.gradle.kts");
  if (pom === undefined && gradle === undefined && !settings) return undefined;
  const all = `${pom ?? ""}${gradle ?? ""}${(await files.read(".java-version")) ?? ""}`;
  const version =
    /<(?:maven\.compiler\.(?:release|source|target)|java\.version|release)>\s*(?:1\.)?(\d+)/.exec(
      all,
    )?.[1] ??
    /JavaLanguageVersion\.of\((\d+)\)|(?:source|target)Compatibility\s*=?\s*(?:JavaVersion\.VERSION_)?["']?(?:1[._])?(\d+)/
      .exec(all)
      ?.slice(1)
      .find(Boolean) ??
    /^(\d+)/.exec((await files.read(".java-version")) ?? "")?.[1];
  // Very old targets are built by any newer Java.
  const needs: Recipe["needs"] = [
    { tool: "java", version: version && Number(version) > 17 ? version : "17" },
  ];
  const spring = /spring-boot|org\.springframework\.boot/.test(all);
  const kind = spring ? "opens" : "tests_only";
  if (pom !== undefined) {
    const mvn = has("mvnw") ? "sh mvnw" : "mvn";
    return make(
      kind,
      needs,
      {
        // Runs the plugin for tests with none of them, so that it is fetched.
        install: `${javaProxy} && ${mvn} -B -q test -Dtest=NoSuchTest -DfailIfNoTests=false -Dsurefire.failIfNoSpecifiedTests=false`,
        build: `${mvn} -o -B -q compile`,
        test: `${mvn} -o -B test`,
        ...(spring
          ? { start: `SERVER_PORT={port} ${mvn} -o -B spring-boot:run` }
          : {}),
      },
      {
        build: `${mvn} compile`,
        test: `${mvn} test`,
        ...(spring ? { start: `${mvn} spring-boot:run` } : {}),
      },
    );
  }
  const run = has("gradlew") ? "sh gradlew" : "gradle";
  return make(
    kind,
    needs,
    {
      install: `${javaProxy} && ${run} --no-daemon testClasses`,
      build: `${run} --no-daemon --offline assemble`,
      test: `${run} --no-daemon --offline test`,
      ...(spring
        ? { start: `SERVER_PORT={port} ${run} --no-daemon --offline bootRun` }
        : {}),
    },
    {
      build: `${run} assemble`,
      test: `${run} test`,
      ...(spring ? { start: `${run} bootRun` } : {}),
    },
  );
}

async function rubyRecipe(files: Files): Promise<Recipe | undefined> {
  const has = (p: string) => files.paths.includes(p);
  const spec = files.paths.find((p) => /^[^/]+\.gemspec$/.test(p));
  const gemfile = await files.read("Gemfile");
  if (gemfile === undefined && !spec) return undefined;
  const needs: Recipe["needs"] = [{ tool: "ruby" }];
  // A library without a Gemfile gets one for the run.
  const make_ =
    gemfile === undefined
      ? `printf 'source "https://rubygems.org"\\ngemspec\\n' > Gemfile && `
      : "";
  const install = `${make_}bundle config set --local path vendor/bundle && bundle install`;
  const rspec = files.paths.some((p) => /^spec\/.*_spec\.rb$/.test(p));
  const minitest = files.paths.some((p) =>
    /^test\/.*(_test|test_[^/]*)\.rb$/.test(p),
  );
  const test =
    has("bin/rails") && minitest
      ? "bundle exec rails test"
      : rspec
        ? "bundle exec rspec"
        : has("Rakefile") && minitest
          ? "bundle exec rake test"
          : undefined;
  const start = has("config/application.rb")
    ? "bundle exec rails server -p {port}"
    : has("config.ru")
      ? "bundle exec rackup -p {port}"
      : has("app.rb") && /sinatra/.test(gemfile ?? "")
        ? "bundle exec ruby app.rb -p {port}"
        : undefined;
  return make(
    start ? "opens" : "tests_only",
    needs,
    { install, ...(test ? { test } : {}), ...(start ? { start } : {}) },
    {
      install: "bundle install",
      ...(test ? { test } : {}),
      ...(start ? { start } : {}),
    },
  );
}

async function otherRecipe(files: Files): Promise<Recipe | undefined> {
  const has = (p: string) => files.paths.includes(p);
  const composer = await files.read("composer.json");
  if (composer !== undefined) {
    const test = /"phpunit\/phpunit"|"pestphp\/pest"/.test(composer)
      ? composer.includes("pestphp/pest")
        ? "vendor/bin/pest"
        : "vendor/bin/phpunit"
      : undefined;
    const start = has("artisan")
      ? "php artisan serve --port={port}"
      : has("public/index.php")
        ? "php -S localhost:{port} -t public"
        : undefined;
    return make(
      start ? "opens" : "tests_only",
      [{ tool: "php" }, { tool: "composer" }],
      {
        install: "composer install --no-interaction --no-scripts",
        ...(test ? { test } : {}),
        ...(start ? { start } : {}),
      },
    );
  }
  if (has("mix.exs"))
    return make("tests_only", [{ tool: "elixir" }], {
      install: "mix local.hex --force && mix deps.get",
      test: "mix test",
    });
  if (files.paths.some((p) => /\.(sln|csproj)$/.test(p)))
    return make("tests_only", [{ tool: "dotnet" }], {
      install: "dotnet restore",
      build: "dotnet build",
      test: "dotnet test",
    });
  if (has("Package.swift"))
    return make("tests_only", [{ tool: "swift" }], {
      build: "swift build",
      test: "swift test",
    });
  return undefined;
}

/** The last resort: what a Makefile names, or a page of plain files. */
async function plainRecipe(files: Files): Promise<Recipe> {
  const text = await files.read("Makefile");
  if (text !== undefined) {
    const targets = new Set(
      [...text.matchAll(/^([\w-]+):(?!=)/gm)].map((m) => m[1]),
    );
    const target = (...names: string[]) => {
      const found = names.find((n) => targets.has(n));
      return found ? `make ${found}` : undefined;
    };
    const install = target("install-deps", "deps", "setup");
    const build = target("build", "all");
    const test = target("test", "check");
    const start = target("run", "serve", "start", "dev");
    return make(start ? "opens" : "tests_only", [], {
      ...(install ? { install } : {}),
      ...(build ? { build } : {}),
      ...(test ? { test } : {}),
      ...(start ? { start } : {}),
    });
  }
  if (files.paths.includes("index.html"))
    return make("opens", [{ tool: "python" }], {
      start: "python3 -m http.server {port} --bind 127.0.0.1",
    });
  return make("tests_only", [], {});
}

const kinds = [
  goRecipe,
  rustRecipe,
  javaRecipe,
  pythonRecipe,
  rubyRecipe,
  otherRecipe,
];

const manifests =
  /^[\w.-]+\/(package\.json|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|pyproject\.toml|requirements\.txt|manage\.py|Gemfile|composer\.json)$/;

async function atRoot(files: Files) {
  const node = await manifest(files);
  const scripts = node?.scripts ?? {};
  // A package.json beside another language may only hold its tools.
  const leads =
    ["dev", "start", "test", "build"].some((n) => scripts[n]) ||
    node?.dependencies;
  if (leads) return nodeRecipe(files);
  for (const kind of kinds) {
    const found = await kind(files);
    if (found) return found;
  }
  return node ? nodeRecipe(files) : undefined;
}

/** The database, when the settings and files say plainly which one it is. */
async function databaseOf(files: Files, settings: string[], run: FoundRun) {
  const prisma = await files.read("prisma/schema.prisma");
  const drizzle =
    (await files.read("drizzle.config.ts")) ??
    (await files.read("drizzle.config.js"));
  const rails = await files.read("config/database.yml");
  const django = files.paths.includes("manage.py")
    ? await holding(files, /(^|\/)settings(\/\w+)?\.py$/, /DATABASE_URL/, 10)
    : [];
  const kindOf = (text = "") =>
    /postgres/i.test(text)
      ? ("postgres" as const)
      : /sqlite/i.test(text)
        ? ("sqlite" as const)
        : undefined;
  if (prisma) {
    const block = /datasource\s+\w+\s*\{([^}]*)\}/.exec(prisma)?.[1] ?? "";
    const kind = kindOf(/provider\s*=\s*"(\w+)"/.exec(block)?.[1]);
    const config = (await files.read("prisma.config.ts")) ?? "";
    const setting = /env\(["'](\w+)["']\)/.exec(block + config)?.[1];
    // A file that the schema names itself cannot be replaced.
    return kind && setting
      ? { kind, setting, migrate: "npx --no-install prisma migrate deploy" }
      : undefined;
  }
  if (!settings.includes("DATABASE_URL")) return undefined;
  const found = (kind: "postgres" | "sqlite" | undefined, migrate?: string) =>
    kind
      ? { kind, setting: "DATABASE_URL", ...(migrate ? { migrate } : {}) }
      : undefined;
  if (drizzle)
    return found(
      kindOf(/dialect:\s*["'](\w+)/.exec(drizzle)?.[1]),
      "npx --no-install drizzle-kit migrate",
    );
  // A script of the project itself, for a driver without a tool of its own.
  const { scripts, dependencies } = (await manifest(files)) ?? {};
  if (scripts?.migrate && (dependencies?.pg || dependencies?.postgres))
    return found("postgres", "npm run migrate");
  if (django.length)
    return found(
      "postgres",
      `${run.start?.split(" manage.py")[0]} manage.py migrate`,
    );
  if (rails)
    return found(
      kindOf(/adapter:\s*(\w+)/.exec(rails)?.[1]) === "postgres"
        ? "postgres"
        : undefined,
      "bundle exec rails db:prepare",
    );
  return undefined;
}

export async function findRecipe(
  files: Files,
  settings: string[],
): Promise<Recipe> {
  let found = await atRoot(files);
  if (!found) {
    // One level down, such as web/ or backend/.
    const order = [
      "web",
      "app",
      "frontend",
      "client",
      "server",
      "backend",
      "api",
    ];
    const rank = (name: string) => {
      const at = order.indexOf(name);
      return at < 0 ? order.length : at;
    };
    const folders = [
      ...new Set(
        files.paths
          .filter((p) => manifests.test(p))
          .map((p) => p.split("/")[0] as string),
      ),
    ]
      .filter((one) => !/^(examples?|test|tests|docs|\..*)$/.test(one))
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    const folder = folders[0];
    if (folder) {
      const inside: Files = {
        paths: files.paths
          .filter((p) => p.startsWith(`${folder}/`))
          .map((p) => p.slice(folder.length + 1)),
        read: (path) => files.read(`${folder}/${path}`),
      };
      const below = await atRoot(inside);
      if (below) {
        const cd = (command: string) => `cd ${folder} && ${command}`;
        const moved = <T extends object>(all: T) =>
          Object.fromEntries(
            Object.entries(all).map(([key, value]) => [
              key,
              ["install", "build", "test", "start"].includes(key)
                ? cd(value as string)
                : value,
            ]),
          ) as T;
        found = {
          needs: below.needs,
          run: moved(below.run),
          plain: moved(below.plain),
        };
      }
    }
  }
  found ??= await plainRecipe(files);
  const database = await databaseOf(files, settings, found.run);
  return database ? { ...found, run: { ...found.run, database } } : found;
}
