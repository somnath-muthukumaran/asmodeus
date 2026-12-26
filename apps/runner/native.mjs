// Builds the small programs that the closed space needs on a Mac.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (process.platform === "darwin") {
  const at = (path) => fileURLToPath(new URL(path, import.meta.url));
  mkdirSync(at("dist/native"), { recursive: true });
  for (const name of ["enter", "left", "session", "peek"])
    execFileSync("clang", [
      "-Wall",
      "-Wextra",
      "-Werror",
      "-O2",
      "-mmacosx-version-min=12.0",
      "-o",
      at(`dist/native/${name}`),
      at(`src/sandbox/native/${name}.c`),
    ]);
}
