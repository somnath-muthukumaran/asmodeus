// Starts what a ticket needs of its app. A service that was not changed and
// cannot run on this computer is answered from its description instead.
import type { Agreement, RunRecipe } from "@asmodeus/contracts";
import { parse } from "yaml";
import { neededParts, reachedFrom } from "./choose.ts";
import {
  type Asked,
  type createApps,
  DidNotStart,
  type Running,
} from "./run.ts";

export type Agreed = Pick<
  Agreement,
  "fromRepositoryId" | "toRepositoryId" | "kind" | "file"
>;

/** What a described web address says, or nothing when it cannot be read. */
export function readDescription(text: string | undefined) {
  if (!text) return undefined;
  try {
    // Aliases are limited, so that a small file cannot become a huge one.
    const found: unknown = parse(text, { maxAliasCount: 100 });
    const paths = (found as { paths?: unknown } | null)?.paths;
    return typeof paths === "object" && paths !== null
      ? (found as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export async function openNeeded(options: {
  apps: Pick<ReturnType<typeof createApps>, "open">;
  recipe: RunRecipe;
  /** The repositories that the ticket changed. */
  changed: string[];
  agreements: Agreed[];
  /** Fresh folders for these repositories, each time it is started. */
  folders: (ids: string[]) => Promise<Record<string, string>>;
  /** The text of a file at the commit that is started. */
  read: (id: string, file: string) => Promise<string | undefined>;
  /** What the parts get beside their own, and may call. */
  given?: Pick<Asked, "settings" | "values" | "ports" | "hosts">;
  signal?: AbortSignal;
  at?: Asked["at"];
  /** Those that were answered from their description, each time one is added. */
  replaced?: (ids: string[]) => void;
  /**
   * Set when a person opens the result: then a test environment that somebody
   * said yes to answers before the description does. Agents never reach it.
   */
  elsewhere?: (ids: string[]) => void;
}): Promise<Running> {
  const { apps, changed, agreements, signal, at, read } = options;
  const recipe = neededParts(options.recipe, changed, agreements);
  const ids = recipe.parts.map((one) => one.repositoryId);
  const standIns: NonNullable<Asked["standIns"]> = {};
  const elsewhere: NonNullable<Asked["elsewhere"]> = {};
  for (;;) {
    signal?.throwIfAborted();
    try {
      return await apps.open({
        recipe,
        folders: await options.folders(ids),
        standIns,
        elsewhere,
        ...options.given,
        ...(signal ? { signal } : {}),
        ...(at ? { at } : {}),
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (!(error instanceof DidNotStart)) throw error;
      const { part } = error;
      // What was changed has to run for real. So does what calls it: the change
      // may be why it does not start.
      const reached = reachedFrom(recipe, [part], agreements);
      if (changed.some((id) => reached.has(id))) throw error;
      if (Object.hasOwn(standIns, part)) throw error;
      const { testEnvironment } =
        recipe.parts.find((one) => one.repositoryId === part) ?? {};
      const called = recipe.parts.some((one) =>
        one.needs?.some((need) => need.repositoryId === part),
      );
      if (options.elsewhere && testEnvironment && called) {
        if (Object.hasOwn(elsewhere, part)) throw error;
        elsewhere[part] = testEnvironment.address;
        options.elsewhere(Object.keys(elsewhere));
        continue;
      }
      const agreement = agreements.find(
        (one) => one.toRepositoryId === part && one.kind === "openapi",
      );
      const kind = recipe.parts.find((one) => one.repositoryId === part)?.kind;
      const description =
        agreement && kind === "opens"
          ? readDescription(await read(part, agreement.file))
          : undefined;
      if (!description) throw error;
      standIns[part] = description;
      options.replaced?.(Object.keys(standIns));
    }
  }
}
