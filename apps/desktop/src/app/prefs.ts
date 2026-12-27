// What a person chose for this computer. Nothing secret goes in here.
import type { Appearance } from "@asmodeus/ui";
import { useState, useSyncExternalStore } from "react";

export type Prefs = { theme: Appearance["theme"]; collapsed: boolean };

const standard: Prefs = { theme: "system", collapsed: false };
const keyOf = (person: string) => `asmodeus.prefs.${person}`;

function read(person: string): Prefs {
  try {
    const kept = localStorage.getItem(keyOf(person));
    return { ...standard, ...(kept && (JSON.parse(kept) as Partial<Prefs>)) };
  } catch {
    return standard;
  }
}

export function usePrefs(person: string | undefined) {
  const [changed, setChanged] = useState<Record<string, Prefs>>({});
  const prefs = person ? (changed[person] ?? read(person)) : standard;
  const save = (part: Partial<Prefs>) => {
    if (!person) return;
    const next = { ...prefs, ...part };
    setChanged((all) => ({ ...all, [person]: next }));
    try {
      localStorage.setItem(keyOf(person), JSON.stringify(next));
    } catch {
      // Then the choice lasts until the app is closed.
    }
  };
  return [prefs, save] as const;
}

const dark = () => window.matchMedia?.("(prefers-color-scheme: dark)");

/** Whether the computer itself is dark. */
export const useSystemDark = () =>
  useSyncExternalStore(
    (changed) => {
      const query = dark();
      query?.addEventListener("change", changed);
      return () => query?.removeEventListener("change", changed);
    },
    () => dark()?.matches ?? false,
  );
