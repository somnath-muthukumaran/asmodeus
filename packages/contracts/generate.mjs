// Writes types.gen.go and src/types.gen.ts from openapi.yaml.
// With --check it writes to a temporary folder and compares instead.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const require = createRequire(import.meta.url);

// openapi-typescript needs the TypeScript 5 API; the repository compiles with 7.
const typescript5 = pathToFileURL(require.resolve("typescript5")).href;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "typescript"
      ? { url: typescript5, shortCircuit: true }
      : next(specifier, context),
});
const { default: openapiTS, astToString } = await import("openapi-typescript");

const check = process.argv.includes("--check");
const out = check ? mkdtempSync(join(tmpdir(), "contracts-")) : root;
const goFile = join(out, "types.gen.go");
const tsFile = join(out, check ? "types.gen.ts" : "src/types.gen.ts");

try {
  execFileSync(
    "go",
    [
      "run",
      "github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0",
      "-config",
      "oapi-codegen.yaml",
      "-o",
      goFile,
      "openapi.yaml",
    ],
    { cwd: root, stdio: "inherit" },
  );
  execFileSync("gofmt", ["-w", goFile], { stdio: "inherit" });

  const ast = await openapiTS(pathToFileURL(join(root, "openapi.yaml")));
  // Biome only formats files of the project, so the text goes through stdin.
  const formatted = execFileSync(
    process.execPath,
    [
      require.resolve("@biomejs/biome/bin/biome"),
      "format",
      "--stdin-file-path=src/types.gen.ts",
    ],
    {
      cwd: root,
      input: `// Generated from openapi.yaml. Do not edit.\n\n${astToString(ast)}`,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  writeFileSync(tsFile, formatted);

  if (check) {
    const stale = [
      [goFile, "types.gen.go"],
      [tsFile, "src/types.gen.ts"],
    ].filter(
      ([made, kept]) =>
        readFileSync(made, "utf8") !== readFileSync(join(root, kept), "utf8"),
    );
    for (const [, kept] of stale) {
      console.error(`${kept} is out of date: run "pnpm generate"`);
    }
    process.exitCode = stale.length > 0 ? 1 : 0;
  }
} finally {
  if (check) rmSync(out, { recursive: true, force: true });
}
