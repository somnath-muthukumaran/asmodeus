// What a person asks to be written into their folder: a start of Git, or a
// branch with what was not saved. Files that look like secrets stay out.
import { existsSync } from "node:fs";
import { appendFile, lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { isAddress } from "../jobs/git.ts";
import { git, isSecret, Problem } from "./read.ts";

const zeros = (output: string) => output.split("\0").filter(Boolean);

async function must(
  folder: string,
  args: string[],
  options?: Parameters<typeof git>[2],
) {
  const { code, output } = await git(folder, args, options);
  if (code !== 0)
    throw new Problem(`Git could not do “${args[0]}” in “${folder}”.`);
  return output.trim();
}

/** The person's name in Git, or a neutral one when none is set. */
async function author(folder: string): Promise<NodeJS.ProcessEnv> {
  const has = async (key: string) =>
    (await git(folder, ["config", key])).code === 0;
  if ((await has("user.name")) && (await has("user.email"))) return {};
  return {
    GIT_AUTHOR_NAME: "Asmodeus",
    GIT_AUTHOR_EMAIL: "asmodeus@localhost",
    GIT_COMMITTER_NAME: "Asmodeus",
    GIT_COMMITTER_EMAIL: "asmodeus@localhost",
  };
}

const left = [
  ".env*",
  "!.env.example",
  "!.env.sample",
  "!.env.template",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "*.jks",
  "*.keystore",
  "id_rsa*",
  "id_ed25519*",
  "id_ecdsa*",
  "secrets/",
  "node_modules/",
  ".venv/",
  "__pycache__/",
  "target/",
  ".DS_Store",
];

/** Starts Git in a folder, with all of it as the first commit. */
export async function beginGit(folder: string) {
  if (isAddress(folder))
    throw new Problem(
      "Nothing is saved in this repository yet. Push a first commit to it, then look again.",
    );
  if (await lstat(join(folder, ".git")).catch(() => undefined)) {
    // Git may be there with nothing saved in it. Then it is used as it is.
    const saved = await must(folder, ["for-each-ref", "--count=1"]);
    if (saved) throw new Problem("This folder has Git by now.");
  } else await must(folder, ["init", "--quiet", "--initial-branch=main"]);
  await mkdir(join(folder, ".git/info"), { recursive: true });
  await appendFile(join(folder, ".git/info/exclude"), `${left.join("\n")}\n`);
  await must(folder, ["add", "-A"]);
  // A list of the project may ask for them all the same.
  const secrets = zeros(await must(folder, ["ls-files", "-z"])).filter(
    isSecret,
  );
  if (secrets.length)
    await must(folder, ["update-index", "--force-remove", "-z", "--stdin"], {
      input: secrets.map((path) => `${path}\0`).join(""),
    });
  await must(
    folder,
    [
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "--no-verify",
      "--allow-empty",
      "-m",
      "First commit",
    ],
    { env: await author(folder) },
  );
}

/**
 * Saves what is not in Git on a new branch. The folder, its index and its
 * current branch stay as they are.
 */
export async function saveChanges(
  folder: string,
  data: string,
  now = new Date(),
): Promise<string> {
  await mkdir(data, { recursive: true, mode: 0o700 });
  const own = await mkdtemp(join(data, "save-"));
  const env = { ...(await author(folder)), GIT_INDEX_FILE: join(own, "index") };
  try {
    const head = await must(folder, ["rev-parse", "--verify", "HEAD"]);
    await must(folder, ["read-tree", head], { env });
    await git(folder, ["update-index", "-q", "--refresh"], { env });
    const changed = zeros(
      await must(
        folder,
        ["ls-files", "-z", "-m", "-d", "-o", "--exclude-standard"],
        { env },
      ),
    ).filter(
      // A folder here is another repository.
      (path) => !path.endsWith("/") && !isSecret(path),
    );
    await must(folder, ["update-index", "--add", "--remove", "-z", "--stdin"], {
      env,
      input: [...new Set(changed)].map((path) => `${path}\0`).join(""),
    });
    const tree = await must(folder, ["write-tree"], { env });
    if (tree === (await must(folder, ["rev-parse", `${head}^{tree}`])))
      throw new Problem(
        "There is nothing to save, apart from files that look like secrets.",
      );
    const commit = await must(
      folder,
      ["commit-tree", tree, "-p", head, "-m", "Changes that were not saved"],
      { env },
    );
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
    for (let n = 1; n < 100; n++) {
      const branch = n === 1 ? `saved-${day}` : `saved-${day}-${n}`;
      // Only when there is none with this name.
      const made = await git(folder, [
        "update-ref",
        `refs/heads/${branch}`,
        commit,
        "",
      ]);
      if (made.code === 0) return branch;
    }
    throw new Problem("No new branch could be made.");
  } finally {
    if (existsSync(own)) await rm(own, { recursive: true, force: true });
  }
}
