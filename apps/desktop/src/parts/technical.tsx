// File names, commands and exact numbers: off until the person wants them.
import type { ReactNode } from "react";
import { usePrefs } from "../app/prefs.ts";
import { useParts } from "./context.ts";

export function useTechnical() {
  const [prefs, save] = usePrefs(useParts().me.person.id);
  return [
    prefs.technical,
    (technical: boolean) => save({ technical }),
  ] as const;
}

export function Technical({ children }: { children: ReactNode }) {
  return useTechnical()[0] ? children : null;
}
