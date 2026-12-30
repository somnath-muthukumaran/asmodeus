// Which repositories the person of this computer cannot open. Git is asked with
// their own sign-in, and never asks them for one.
import { execFile } from "node:child_process";
import type { Repository } from "@asmodeus/contracts";
import { isAddress, signIn } from "../jobs/git.ts";

type Place = Pick<Repository, "id" | "place" | "mainBranch">;

const ask = (env: NodeJS.ProcessEnv, args: string[]) =>
  new Promise<string | undefined>((done) => {
    execFile(
      "git",
      args,
      { env: { ...env, ...signIn(), LC_ALL: "C" }, timeout: 20_000 },
      (error, _, wrote) =>
        done(error ? wrote || error.message || "failed" : undefined),
    );
  });

/** What a host says when somebody may not read. Anything else may be the line. */
const refused =
  /not found|does not exist|denied|forbidden|\b40[134]\b|authentication failed|could not read (username|password)|terminal prompts disabled/i;

export function createReach(options: {
  repositories: () => Promise<Place[]>;
  env: NodeJS.ProcessEnv;
  /** How long an answer about an address is used. */
  fresh?: number;
}) {
  const { repositories, env, fresh = 10 * 60_000 } = options;
  const known = new Map<string, { at: number; closed: boolean }>();
  const isClosed = async ({ place, mainBranch }: Place) => {
    const branch = `refs/heads/${mainBranch}`;
    if (!isAddress(place))
      return !!(await ask(env, [
        "-C",
        place,
        "rev-parse",
        "--verify",
        "--end-of-options",
        branch,
      ]));
    const before = known.get(place);
    if (before && Date.now() - before.at < fresh) return before.closed;
    const wrong = await ask(env, ["ls-remote", "--", place, branch]);
    // Without a connection nobody knows, and what was known stays.
    const closed = wrong
      ? refused.test(wrong) || (before?.closed ?? false)
      : false;
    known.set(place, { at: Date.now(), closed });
    return closed;
  };
  return async (): Promise<string[]> => {
    const all = await repositories();
    const closed = await Promise.all(all.map(isClosed));
    return all.filter((_, i) => closed[i]).map((one) => one.id);
  };
}
