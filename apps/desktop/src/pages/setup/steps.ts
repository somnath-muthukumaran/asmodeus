// The step of Setup that is open. It is kept, so that closing the app in the
// middle loses nothing.
import type { Me } from "@asmodeus/contracts";
import { type Prefs, usePrefs } from "../../app/prefs.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { steps } from "./words.ts";

/** The step about people, and the last page after all steps. */
export const peopleStep = 4;

/** Whether the app opens with Setup. */
export const setupIsOpen = (me: Me, prefs: Prefs) =>
  !me.organisation || !!prefs.setup;

export function useStep(me: Me) {
  const [prefs, save] = usePrefs(me.person.id);
  const kept = Math.trunc(Number(prefs.setup) || 0);
  // Whoever joined only connects a provider, and sees what they have then.
  const joined = !!prefs.joined && kept > 0;
  // Nothing follows on a name that is not there.
  const step = me.organisation ? Math.min(Math.max(kept, 0), steps.length) : 0;
  return [
    step,
    /** Without a step, Setup is over. */
    (next?: number) =>
      save({ setup: next || undefined, ...(!next && { joined: undefined }) }),
    joined,
  ] as const;
}

/** Opens the app that was made. Whoever is in Setup goes on there. */
export function useAfterApp() {
  const { me, go } = useParts();
  const { open } = useApps();
  const [prefs, save] = usePrefs(me.person.id);
  const goesOn = !!prefs.setup;
  return {
    label: goesOn ? "Go on with setup" : "Open it",
    after: (appId: string, path?: string) => {
      open(appId);
      save({ app: appId, ...(goesOn && { setup: peopleStep }) });
      go(path ?? (goesOn ? "/setup" : "/"), true);
    },
  };
}
