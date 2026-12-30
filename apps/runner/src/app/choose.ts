// Which parts of an app a ticket needs. The others are not started.
import type { Agreement, RunPart, RunRecipe } from "@asmodeus/contracts";

type Calls = Pick<Agreement, "fromRepositoryId" | "toRepositoryId">[];

/** All that a part calls, also through others, with the part itself. */
export function reachedFrom(
  recipe: RunRecipe,
  from: Iterable<string>,
  agreements: Calls,
) {
  // A set also goes through what is added on the way.
  const reached = new Set(from);
  for (const id of reached) {
    const part = recipe.parts.find((one) => one.repositoryId === id);
    for (const need of part?.needs ?? []) reached.add(need.repositoryId);
    for (const one of agreements)
      if (one.fromRepositoryId === id) reached.add(one.toRepositoryId);
  }
  return reached;
}

/**
 * What was changed, those that call it, the part that a person opens, and all
 * that these need. Without a map nobody knows, so all of it is started.
 */
export function neededParts(
  recipe: RunRecipe,
  changed: string[],
  agreements: Calls = [],
): RunRecipe {
  if (!agreements.length && !recipe.parts.some((one) => one.needs?.length))
    return recipe;
  const wanted = new Set(changed);
  for (const one of agreements)
    if (changed.includes(one.toRepositoryId)) wanted.add(one.fromRepositoryId);
  for (const { repositoryId, needs = [] } of recipe.parts)
    if (needs.some((need) => changed.includes(need.repositoryId)))
      wanted.add(repositoryId);
  const opened = recipe.parts.findLast((one) => one.kind === "opens");
  if (opened) wanted.add(opened.repositoryId);
  const all = reachedFrom(recipe, wanted, agreements);
  const parts = recipe.parts.filter((one: RunPart) =>
    all.has(one.repositoryId),
  );
  return parts.length ? { ...recipe, parts } : recipe;
}
