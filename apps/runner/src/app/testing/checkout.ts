// Repositories for the tests, checked out below a data folder as for a run.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createGit } from "../../jobs/git.ts";

export type Files = Record<string, string>;

export function repositories(base: string, data: string) {
  const git = createGit({ data });
  const made = new Map<string, string>();

  const commit = async (id: string, files: Files) => {
    const place = join(base, "sources", id);
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(place, path)), { recursive: true });
      await writeFile(join(place, path), text);
    }
    const run = (...args: string[]) =>
      execFileSync("git", ["-C", place, ...args], { stdio: "ignore" });
    run("init", "-q", "-b", "main");
    run("add", "-A");
    run("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "one");
    const source = { id, place, mainBranch: "main", protectedFiles: [] };
    made.set(id, await git.start(source, []));
  };

  /** A fresh folder for each repository. */
  const checkOut = async (...ids: string[]) => {
    await mkdir(join(data, "checkouts"), { recursive: true });
    const at = await mkdtemp(join(data, "checkouts", "c-"));
    const folders: Record<string, string> = {};
    for (const id of ids) {
      folders[id] = join(at, id);
      const index = `${folders[id]}.index`;
      await git.checkOut(id, made.get(id) as string, folders[id], index);
    }
    return folders;
  };

  return { commit, checkOut };
}
