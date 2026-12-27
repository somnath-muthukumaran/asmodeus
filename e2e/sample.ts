// `pnpm sample`: fills a new folder with the sample organisation and opens the
// desktop app with it.
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { newFolder } from "./programs.ts";

const root = join(import.meta.dirname, "..");
const data = newFolder("sample");
const alone = process.argv.includes("--alone") ? ["--alone"] : [];
execFileSync("go", ["run", "./dev", "fill", "--data", data, ...alone], {
  cwd: join(root, "apps/server"),
  stdio: "inherit",
});
console.log(`Sample data is in ${data}`);
const app = spawnSync("pnpm", ["start"], {
  cwd: root,
  env: { ...process.env, ASMODEUS_DATA: data },
  stdio: "inherit",
});
process.exit(app.status ?? 1);
