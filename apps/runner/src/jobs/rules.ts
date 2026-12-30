// New texts of files with rules. An agent only proposes them and a person
// decides, so here is checked what may be put before a person, and into the code.
import type { RuleChange } from "@asmodeus/contracts";
import { protects, ruleFiles } from "../sandbox/protected.ts";
import { cover, covered } from "../sandbox/secrets.ts";
import type { Git } from "./git.ts";

const longest = 200_000;
const most = 20;

/** Why no text may be put at this path, if so. */
export function notRules(path: string, closed: string[]): string | undefined {
  const names = path.split("/");
  if (
    // biome-ignore lint/suspicious/noControlCharactersInRegex: they are refused
    /[\\\x00-\x1f\x7f]/.test(path) ||
    names.some((name) => ["", ".", "..", ".git"].includes(name.toLowerCase()))
  )
    return "it is not a plain path inside the repository";
  if (!protects(ruleFiles)(path)) return "it is not a file with rules";
  if (protects(closed)(path)) return "it is a protected file";
  return undefined;
}

const tooLong = (text: string) => Buffer.byteLength(text) > longest;

/**
 * What of the proposed texts may go to a person, each with the text of the file
 * at this commit, and a sentence for each that is left out.
 */
export async function proposals(
  git: Git,
  at: { repositoryId: string; commit: string; closed: string[] },
  changes: RuleChange[],
): Promise<{ kept: RuleChange[]; left: string[] }> {
  const { repositoryId, commit, closed } = at;
  const kept: RuleChange[] = [];
  const left: string[] = [];
  const paths = new Set<string>();
  for (const { path, text, why } of changes) {
    const leave = (reason: string) =>
      left.push(
        `A new text for “${cover(path).slice(0, 200)}” was left out: ${reason}.`,
      );
    const wrong = notRules(path, closed);
    if (wrong) {
      leave(wrong);
      continue;
    }
    if (paths.has(path.toLowerCase())) {
      leave("the file was named twice");
      continue;
    }
    paths.add(path.toLowerCase());
    if (kept.length >= most) {
      leave(`there are more than ${most}`);
      continue;
    }
    const slot = await git.slot(repositoryId, commit, path);
    if (!slot) {
      leave("a link, a folder or another name is in its place");
      continue;
    }
    const before = slot.mode
      ? await git.read(repositoryId, commit, path)
      : undefined;
    // What an agent reads is covered, so the mark stands for a key too.
    if (
      cover(text) !== text ||
      (text.includes(covered) && !before?.includes(covered))
    )
      leave("it holds a key or a password");
    else if (tooLong(text)) leave("it is too long");
    else if (slot.mode && before === undefined)
      leave("the file is too long to compare");
    else if (before !== undefined && cover(before) !== before)
      leave("the file holds a key or a password now");
    else if (before !== undefined && tooLong(before))
      leave("the file is too long to compare");
    else if (before === text) leave("the file has this text already");
    else
      kept.push({
        path,
        text,
        why: why.slice(0, 500),
        ...(before === undefined ? {} : { before }),
      });
  }
  return { kept, left };
}
