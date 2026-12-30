// The step of Setup that is open. It is kept, so that closing the app in the
// middle loses nothing.
import type { Me } from "@asmodeus/contracts";
import { type Prefs, usePrefs } from "../../app/prefs.ts";
import { steps } from "./words.ts";

/** Whether the app opens with Setup. */
export const setupIsOpen = (me: Me, prefs: Prefs) =>
  !me.organisation || !!prefs.setup;

export function useStep(me: Me) {
  const [prefs, save] = usePrefs(me.person.id);
  const kept = Math.trunc(Number(prefs.setup) || 0);
  // Nothing follows on a name that is not there.
  const step = me.organisation
    ? Math.min(Math.max(kept, 0), steps.length - 1)
    : 0;
  return [
    step,
    /** Without a step, Setup is over. */
    (next?: number) => save({ setup: next || undefined }),
  ] as const;
}
