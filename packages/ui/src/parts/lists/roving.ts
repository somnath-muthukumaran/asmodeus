import { useState } from "react";

/** One tab stop for a group of entries; the arrow keys move inside it. */
export function useRoving(ids: string[], first?: string) {
  const [active, setActive] = useState<string>();
  const stop =
    [active, first].find((id) => id !== undefined && ids.includes(id)) ??
    ids[0];
  return [stop, setActive] as const;
}

/** Where Up, Down, Home and End lead in a list, or undefined for other keys. */
export function step(key: string, index: number, length: number) {
  if (key === "ArrowUp") return Math.max(0, index - 1);
  if (key === "ArrowDown") return Math.min(length - 1, index + 1);
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return undefined;
}

/** Adds the id if it is missing, takes it out if it is there. */
export const toggled = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
