// `pnpm sample`: fills a new folder with the sample organisation and opens the
// desktop app with it. With `--new` the folder is as good as empty: the app opens
// as on its first day, still with made-up answers.
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "./programs.ts";

const root = join(import.meta.dirname, "..");
const data = newFolder("sample");
const alone = process.argv.includes("--alone") ? ["--alone"] : [];
if (process.argv.includes("--new")) {
  // The app sees by this file that no coding tool may be started here.
  writeFileSync(join(data, "sample"), "", { mode: 0o600 });
} else {
  execFileSync("go", ["run", "./dev", "fill", "--data", data, ...alone], {
    cwd: join(root, "apps/server"),
    stdio: "inherit",
  });
}
console.log(`Sample data is in ${data}`);
const app = spawnSync("pnpm", ["start"], {
  cwd: root,
  env: { ...process.env, ASMODEUS_DATA: data },
  stdio: "inherit",
});
process.exit(app.status ?? 1);
