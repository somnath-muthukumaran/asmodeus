// Mine and Team, with the same meaning on every list.
import type { Me } from "@asmodeus/contracts";
import { usePrefs } from "../app/prefs.ts";
import { useParts } from "./context.ts";

export type Scope = "mine" | "team";

/** Mine: the person owns it, or it waits for a decision of this person. */
export const mine = (item: { ownerId?: string }, me: Me, waitsForMe: boolean) =>
  item.ownerId === me.person.id || waitsForMe;

/**
 * One choice for all lists. `standard` counts until the person chooses. Working
 * alone there is nothing to choose, and everything shows.
 */
export function useScope(standard: Scope = "team") {
  const { me } = useParts();
  const [prefs, save] = usePrefs(me.person.id);
  const scope: Scope = me.alone ? "team" : (prefs.scope ?? standard);
  return [scope, (next: Scope) => save({ scope: next })] as const;
}
