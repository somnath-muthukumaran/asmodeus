// Patterns of protected files. "*" stays inside one name, "**" does not. A
// pattern without a slash holds in every folder.
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";

/**
 * Files that set rules for agents, tests and pipelines. An agent may read them,
 * but what it changes in them is never saved.
 */
export const ruleFiles = [
  "AGENTS.md",
  "CLAUDE.md",
  ".claude/**",
  ".codex/**",
  ".opencode/**",
  "opencode.json*",
  ".mcp.json",
  "vitest.config.*",
  "vitest.workspace.*",
  "jest.config.*",
  "playwright.config.*",
  "cypress.config.*",
  "karma.conf.*",
  ".mocharc.*",
  "pytest.ini",
  "tox.ini",
  ".husky/**",
  ".githooks/**",
  "lefthook.y*ml",
  ".pre-commit-config.y*ml",
  "**/.github/workflows/**",
  "**/.github/actions/**",
  ".gitlab-ci.yml",
  "**/.circleci/**",
  "Jenkinsfile",
  "azure-pipelines.yml",
];

function source(pattern: string): string {
  let text = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] as string;
    if (c === "*" && pattern[i + 1] === "*") {
      i++;
      if (pattern[i + 1] === "/") {
        i++;
        text += "(.*/)?";
      } else text += ".*";
    } else if (c === "*") text += "[^/]*";
    else if (c === "?") text += "[^/]";
    else text += c.replace(/[.+^${}()|[\]\\]/, "\\$&");
  }
  return text;
}

function parts(pattern: string) {
  const clean = pattern
    .trim()
    .replace(/^\.?\//, "")
    .replace(/\/$/, "");
  const deep = clean.replace(/^\*\*\//, "");
  // "secrets/**" protects the folder itself as well.
  const whole = deep.replace(/\/\*\*$/, "");
  return {
    whole,
    anywhere: !deep.replace(/\/\*\*$/, "").includes("/") || clean !== deep,
  };
}

/** Regular expressions for a path below a repository, without its start. */
export function expressions(patterns: string[]): string[] {
  return patterns
    .filter((p) => p.trim())
    .map((p) => {
      const { whole, anywhere } = parts(p);
      return `${anywhere ? "(.*/)?" : ""}${source(whole)}(/.*)?`;
    });
}

/** The folders above a protected file. Moving one would hide the file. */
export function foldersAbove(patterns: string[]): string[] {
  return patterns.flatMap((p) => {
    const { whole, anywhere } = parts(p);
    const names = whole.split("/").slice(0, -1);
    return names.map(
      (_, i) =>
        `${anywhere ? "(.*/)?" : ""}${source(names.slice(0, i + 1).join("/"))}`,
    );
  });
}

/** Says whether a path inside a repository is protected. */
export function protects(patterns: string[]): (path: string) => boolean {
  // Mac folders do not tell capitals apart, so neither does this.
  const all = expressions(patterns).map((e) => new RegExp(`^${e}$`, "i"));
  return (path) => all.some((e) => e.test(path));
}

/** The protected files and folders that exist, the outermost only. */
export async function findProtected(
  root: string,
  patterns: string[],
): Promise<{ path: string; folder: boolean }[]> {
  const is = protects(patterns);
  const found: { path: string; folder: boolean }[] = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(dir, entry.name);
      const folder = entry.isDirectory();
      if (is(relative(root, path))) found.push({ path, folder });
      else if (folder && path !== join(root, ".git")) await walk(path);
    }
  };
  await walk(root);
  return found;
}
