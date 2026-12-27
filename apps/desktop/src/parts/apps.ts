// Which app is open. All pages follow the one choice.
import type { AppShort } from "@asmodeus/contracts";
import { usePrefs } from "../app/prefs.ts";
import { useLoaded } from "../lib/session.ts";
import { useParts } from "./context.ts";

export function useApps() {
  const { me } = useParts();
  const { data } = useLoaded<AppShort[]>("/apps", ["app"]);
  const [prefs, save] = usePrefs(me.person.id);
  const apps = (data ?? []).filter((app) => !app.archived);
  return {
    /** All that are in use. Empty until they are known. */
    apps,
    /** The one that is open. Undefined is all apps together. */
    app: apps.find((app) => app.id === prefs.app),
    open: (id: string | undefined) => save({ app: id }),
    /** The app of an item, also one that is no longer in use. */
    appOf: (id: string | undefined) => data?.find((app) => app.id === id),
  };
}
