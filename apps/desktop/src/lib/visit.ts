// When a person was last here. A visit is over once the app was closed, or not
// in front, for half an hour. Kept on this computer.
import { useEffect, useState } from "react";

const over = 30 * 60_000;
const beat = 60_000;
const changed = "asmodeus:visit";

type Kept = {
  /** The end of the visit before this one. */
  before?: number;
  seen: number;
};

const keyOf = (person: string) => `asmodeus.visit.${person}`;

function read(person: string): Kept | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(person)) ?? "null");
    return typeof kept?.seen === "number" ? kept : undefined;
  } catch {
    return undefined;
  }
}

function here(person: string) {
  const now = Date.now();
  const kept = read(person);
  const before =
    kept && now - kept.seen >= over ? kept.seen : (kept?.before ?? undefined);
  try {
    localStorage.setItem(
      keyOf(person),
      JSON.stringify({ seen: now, ...(before !== undefined && { before }) }),
    );
  } catch {
    // Without a place to keep it, no visit is known.
  }
  if (before !== kept?.before) window.dispatchEvent(new Event(changed));
}

/** Notes that the person is here. Once in the app. */
export function useVisit(person: string) {
  useEffect(() => {
    // Opening the app counts, whatever is in front.
    here(person);
    const look = () => {
      if (!document.hidden && document.hasFocus()) here(person);
    };
    const timer = setInterval(look, beat);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [person]);
}

/** When the last visit ended. Nothing in the first one. */
export function useLastVisit(person: string): string | undefined {
  const [, redraw] = useState(0);
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    window.addEventListener(changed, again);
    // The app may have noted it before this was listening.
    again();
    return () => window.removeEventListener(changed, again);
  }, []);
  const before = read(person)?.before;
  return before === undefined ? undefined : new Date(before).toISOString();
}
