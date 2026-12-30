// What is kept on this computer: the files a person has viewed, and how a file
// is laid out.
import { useState } from "react";
import type { FileOfJob } from "./facts.ts";

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Then it lasts as long as the page.
  }
}

function parse(text: string | null): Record<string, string> {
  try {
    return (text && JSON.parse(text)) || {};
  } catch {
    return {};
  }
}

/**
 * A file is viewed as of the checkpoint it was viewed at. After a later one it
 * counts as not viewed.
 */
export function useViewed(person: string, ticket: string) {
  const key = `asmodeus.viewed.${person}.${ticket}`;
  const [seen, setSeen] = useState(() => parse(read(key)));
  const has = (one: FileOfJob) => seen[one.key] === one.checkpoint.id;
  const set = (one: FileOfJob, on: boolean) => {
    const { [one.key]: _, ...others } = seen;
    const next = on ? { ...others, [one.key]: one.checkpoint.id } : others;
    write(key, JSON.stringify(next));
    setSeen(next);
  };
  return { has, set };
}

const layout = "asmodeus.changes.split";

export function useSplit() {
  const [split, setSplit] = useState(() => read(layout) === "true");
  const set = (next: boolean) => {
    write(layout, String(next));
    setSplit(next);
  };
  return [split, set] as const;
}
