// What a person chose for this computer. Nothing secret goes in here.
import type { Appearance } from "@asmodeus/ui";
import { useSyncExternalStore } from "react";

export type Prefs = {
  theme: Appearance["theme"];
  collapsed: boolean;
  /** File names, commands and exact numbers. */
  technical: boolean;
  /** Mine or Team, one choice for all lists. Unset until the person chooses. */
  scope?: "mine" | "team";
  /** The id of the app that is open. Unset is all apps together. */
  app?: string | undefined;
  /** The step of Setup that was left open. Unset when none is. */
  setup?: number | undefined;
  /** Setup is that of a person who joined, and has only one step. */
  joined?: boolean | undefined;
  /** The person does not want to see their first steps any more. */
  stepsHidden?: boolean;
  /** Knowledge was open once. */
  knowledgeSeen?: boolean;
};

const standard: Prefs = { theme: "system", collapsed: false, technical: false };
const keyOf = (person: string) => `asmodeus.prefs.${person}`;

// What could not be written lasts until the app is closed.
const unsaved = new Map<string, string>();
const listeners = new Set<() => void>();

function raw(person: string): string | null {
  try {
    return unsaved.get(person) ?? localStorage.getItem(keyOf(person));
  } catch {
    return unsaved.get(person) ?? null;
  }
}

function parse(kept: string | null): Prefs {
  try {
    return { ...standard, ...(kept && (JSON.parse(kept) as Partial<Prefs>)) };
  } catch {
    return standard;
  }
}

const listen = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

/** Every part that shows a choice follows a change of it. */
export function usePrefs(person: string | undefined) {
  const kept = useSyncExternalStore(listen, () =>
    person ? raw(person) : null,
  );
  const save = (part: Partial<Prefs>) => {
    if (!person) return;
    const next = JSON.stringify({ ...parse(raw(person)), ...part });
    try {
      localStorage.setItem(keyOf(person), next);
      unsaved.delete(person);
    } catch {
      unsaved.set(person, next);
    }
    for (const changed of listeners) changed();
  };
  return [parse(kept), save] as const;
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
