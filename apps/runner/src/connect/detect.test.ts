import { expect, test } from "vitest";
import { detect, languagesOf, missingOf } from "./detect.ts";
import { computer, type Files } from "./testing.ts";

const json = (value: unknown) => JSON.stringify(value);
const found = (files: Files, on = computer) =>
  detect({ paths: Object.keys(files), read: async (path) => files[path] }, on);

test("Node with npm, a framework and its settings", async () => {
  const one = await found({
    "package.json": json({
      scripts: { dev: "vite --open", build: "vite build", test: "vitest" },
      devDependencies: { vite: "7", vitest: "3" },
    }),
    "package-lock.json": "{}",
    "src/main.ts": "",
    "src/main.test.ts": "",
    ".env.example": "API_KEY=sk-abc\nexport PUBLIC_URL=\nPORT=1",
    ".env": "SECRET=1",
  });
  expect(one.languages).toEqual(["TypeScript"]);
  expect(one.run).toEqual({
    kind: "opens",
    install: "npm ci --ignore-scripts --no-audit --no-fund",
    build: "npm run build",
    test: "npm test",
    start: "npm run dev -- --port {port} --strictPort",
    settings: ["API_KEY", "PUBLIC_URL"],
  });
  expect(one.hasTests).toBe(true);
  expect(one.rules).toContain("- Test: `npm run test`");
  expect(JSON.stringify(one)).not.toContain("sk-abc");
});

test("pnpm in the version that the project names, with workspaces", async () => {
  const one = await found({
    "package.json": json({
      packageManager: "pnpm@9.1.0+sha512.abc",
      scripts: { build: "turbo build", test: "turbo test" },
    }),
    "pnpm-lock.yaml": "lockfileVersion: '9.0'",
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "apps/web/package.json": json({ scripts: { dev: "next dev" } }),
    "apps/web/page.tsx": "",
  });
  expect(one.run.install).toContain("pnpm@9.1.0");
  expect(one.run.install).toContain("--frozen-lockfile --ignore-scripts");
  expect(one.run.start).toMatch(
    /^cd apps\/web && .*run dev -- --port \{port\}$/,
  );
  expect(one.run.test).toMatch(/run build && .*run test$/);
});

test.each([
  ["yarn.lock", undefined, /yarn@1 && .*yarn install --frozen-lockfile/],
  [
    "yarn.lock",
    "yarn@4.2.0",
    /cli-dist@4\.2\.0 .*YARN_HTTPS_PROXY.*--immutable/,
  ],
  ["bun.lock", undefined, /bun@1 && .*bun install --frozen-lockfile/],
])("%s %s", async (lock, packageManager, install) => {
  const one = await found({
    "package.json": json({
      ...(packageManager ? { packageManager } : {}),
      scripts: { start: "node server.js" },
      dependencies: { express: "5" },
    }),
    [lock]: "",
    "server.js": "",
  });
  expect(one.run.install).toMatch(install);
  expect(one.run.kind).toBe("opens");
});

test("a library has only tests, a tool runs a command", async () => {
  const library = await found({
    "package.json": json({ scripts: { test: "node --test" } }),
    "index.js": "",
  });
  expect(library.run).toMatchObject({ kind: "tests_only", test: "npm test" });
  const tool = await found({
    "package.json": json({ bin: { x: "./bin/x.js" } }),
    "bin/x.js": "",
  });
  expect(tool.run).toMatchObject({
    kind: "command",
    start: "node bin/x.js --help",
  });
});

test("Node: a server without a framework", async () => {
  const text = "createServer(answer).listen(process.env.PORT);";
  const one = await found({
    "package.json": json({ scripts: { start: "node ./serve.mjs" } }),
    "serve.mjs": text,
  });
  expect(one.run).toMatchObject({ kind: "opens", start: "npm run start" });
  const bare = await found({ "package.json": "{}", "index.js": text });
  expect(bare.run).toMatchObject({ kind: "opens", start: "node index.js" });
});

test("Go: a server under cmd, and a library", async () => {
  const server = await found({
    "go.mod": "module x\n\ngo 1.22\n",
    "cmd/api/main.go":
      'package main\n\nfunc main() {\n  port := flag.Int("port", 80, "")\n  http.ListenAndServe(*port, nil)\n}\n',
    "a_test.go": "package x",
    "tools/gen/go.mod": "module gen",
    "tools/gen/main.go": "package main\n\nfunc main() {}\n",
  });
  expect(server.languages).toEqual(["Go"]);
  expect(server.run).toMatchObject({
    kind: "opens",
    install: "go mod download",
    test: "go test ./...",
    start: "go run ./cmd/api -port={port}",
  });
  const library = await found({
    "go.mod": "module x\ngo 1.22",
    "x.go": "package x",
    "gen/go.mod": "module gen",
    "gen/main.go": "package main\n\nfunc main() {}\n",
  });
  expect(library.run.kind).toBe("tests_only");
});

test.each([
  [
    "Django",
    {
      "manage.py": "",
      "requirements.txt": "django==5\n",
      "polls/tests.py": "",
    },
    /manage\.py runserver 127\.0\.0\.1:\{port\}/,
  ],
  [
    "Flask",
    {
      "requirements.txt": "flask\npytest\n",
      "app.py": "app = Flask(__name__)",
      "tests/test_app.py": "",
    },
    /flask --app app:app run --port \{port\}/,
  ],
  [
    "Python without a framework",
    {
      "requirements.txt": "",
      "app.py": 'HTTPServer(("localhost", port), Handler).serve_forever()',
    },
    /python -m app$/,
  ],
  [
    "FastAPI",
    {
      "pyproject.toml": '[project]\nname = "x"\ndependencies = ["fastapi"]\n',
      "app/main.py": "app = FastAPI()",
    },
    /uvicorn app\.main:app --port \{port\}/,
  ],
])("Python with %s", async (_, files, start) => {
  const one = await found(files);
  expect(one.languages).toEqual(["Python"]);
  expect(one.run.kind).toBe("opens");
  expect(one.run.start).toMatch(start);
  expect(one.run.install).toContain(".venv");
});

test("uv, poetry and a plain package", async () => {
  const project = '[project]\nname = "x"\n';
  const uv = await found({ "pyproject.toml": project, "uv.lock": "" });
  expect(uv.run.install).toContain('uv" sync');
  const poetry = await found({ "pyproject.toml": "[tool.poetry]\n" });
  expect(poetry.run.install).toContain('poetry" install');
  const pip = await found({
    "pyproject.toml": `${project}[dependency-groups]\ntests = ["pytest"]\n`,
    "tests/test_x.py": "",
  });
  expect(pip.run.install).toContain('-e "."');
  expect(pip.run.install).toContain("--group tests");
  expect(pip.run.test).toBe(".venv/bin/python -m pytest");
});

test("Rust: a library and a web server", async () => {
  const library = await found({ "Cargo.toml": "[package]", "src/lib.rs": "" });
  expect(library.run).toMatchObject({
    kind: "tests_only",
    install: "cargo fetch",
    test: "cargo test --offline",
  });
  const server = await found({
    "Cargo.toml": '[dependencies]\naxum = "0.8"\n',
    "src/main.rs": "",
  });
  expect(server.run).toMatchObject({
    kind: "opens",
    start: "cargo run --offline",
  });
});

test("Java with its version, and what is missing", async () => {
  const files = {
    "pom.xml":
      "<java.version>21</java.version><artifactId>spring-boot-starter</artifactId>",
    mvnw: "",
    "src/test/java/AppTest.java": "",
    "src/main/java/App.java": "",
  };
  const { java: _, ...without } = computer;
  const one = await found(files, without);
  expect(one.languages).toEqual(["Java 21"]);
  expect(one.missing).toEqual([
    { name: "Java 21", command: expect.stringContaining("openjdk") },
  ]);
  expect(one.run.test).toBe("sh mvnw -o -B test");
  expect((await found(files)).missing).toEqual([]);
  expect(
    missingOf([{ tool: "java", version: "21" }], without, "darwin"),
  ).toEqual([{ name: "Java 21", command: "brew install openjdk@21" }]);
  expect(
    missingOf([{ tool: "node", version: "24" }], computer, "linux"),
  ).toEqual([{ name: "Node.js 24", command: "sudo apt install nodejs npm" }]);
});

test("Ruby, PHP, a Makefile and plain pages", async () => {
  const ruby = await found({
    Gemfile: "",
    "x.gemspec": "",
    "spec/x_spec.rb": "",
  });
  expect(ruby.run.test).toBe("bundle exec rspec");
  const php = await found({
    "composer.json": '{"require-dev":{"phpunit/phpunit":"11"}}',
    artisan: "",
  });
  expect(php.run.start).toBe("php artisan serve --port={port}");
  const make = await found({ Makefile: "test:\n\techo\nbuild:\n" });
  expect(make.run).toMatchObject({ test: "make test", build: "make build" });
  const page = await found({ "index.html": "" });
  expect(page.run.kind).toBe("opens");
});

test("one level down, and the database", async () => {
  const one = await found({
    "web/package.json": json({
      scripts: { dev: "vite" },
      dependencies: { prisma: "6" },
    }),
    "prisma.txt": "",
  });
  expect(one.run.start).toMatch(/^cd web && npm run dev/);
  const prisma = await found({
    "package.json": json({
      devDependencies: { prisma: "6" },
      scripts: { dev: "vite" },
    }),
    "prisma/schema.prisma":
      'datasource db {\n  provider = "postgresql"\n  url = env("DATABASE_URL")\n}',
  });
  expect(prisma.run.install).toContain("prisma generate");
  expect(prisma.run.database).toEqual({
    kind: "postgres",
    setting: "DATABASE_URL",
    migrate: "npx --no-install prisma migrate deploy",
  });
});

test("languages that only settings files are written in do not count", () => {
  const paths = [...Array(20).keys()].map((n) => `src/${n}.ts`);
  expect(languagesOf([...paths, "eslint.config.js", "a.py"])).toEqual([
    "TypeScript",
  ]);
});

test("rules are proposed only when there are none", async () => {
  const one = await found({ "AGENTS.md": "# Mine" });
  expect(one.hasRules).toBe(true);
  expect(one.rules).toBeUndefined();
});

test.each([
  ["16.5.3", "next dev", "", " --webpack"],
  ["latest", "next", "", " --webpack"],
  ["^15.1.0", "next dev", "", ""],
  ["16.0.0", "next dev --turbopack", "", ""],
  ["16.0.0", "next dev", "watchOptions: { pollIntervalMs: 900 }", ""],
])(
  "Next.js %s with “%s” starts without events of files",
  async (next, dev, config, more) => {
    const app = { scripts: { dev }, dependencies: { next } };
    const alone = await found({
      "package.json": json(app),
      "next.config.ts": config,
    });
    expect(alone.run.start).toBe(`npm run dev --${more} --port {port}`);
    const inside = await found({
      "package.json": json({ workspaces: ["apps/*"] }),
      "apps/web/package.json": json(app),
      "apps/web/next.config.ts": config,
    });
    expect(inside.run.start).toBe(
      `cd apps/web && npm run dev --${more} --port {port}`,
    );
  },
);

test("a plain driver for Postgres is known by its script", async () => {
  const one = (scripts: object) =>
    found({
      "package.json": json({ scripts, dependencies: { pg: "8" } }),
      ".env.example": "DATABASE_URL=\n",
    });
  const { run } = await one({ migrate: "node migrate.js" });
  expect(run.database).toEqual({
    kind: "postgres",
    setting: "DATABASE_URL",
    migrate: "npm run migrate",
  });
  // Nobody is asked for it.
  expect(run.settings).toEqual([]);
  expect((await one({ dev: "next dev" })).run.database).toBeUndefined();
});
