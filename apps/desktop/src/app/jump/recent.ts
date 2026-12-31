// What a person opened last, on this computer. Only addresses are kept: what
// stands behind them comes from the server, so nothing shows that a person may
// no longer see.
import { useEffect } from "react";
import { pageAt } from "../pages.ts";

export type Recent = { key: string; at: string };

const most = 30;
const keyOf = (person: string) => `asmodeus.recent.${person}`;

/** One key for each thing, however it was opened. Nothing for a list. */
export function itemAt(address: string): string | undefined {
  const [path = "", query = ""] = address.split("?", 2);
  const params = new URLSearchParams(query);
  const chat = path === "/" && params.get("chat");
  if (chat) return `chat:${chat}`;
  if (path === "/designs/workspace") {
    const file = params.get("file");
    return file ? `design:${file}` : undefined;
  }
  const found = pageAt(path);
  if (!found?.item || found.page.path === "/running") return undefined;
  return `${found.page.path.slice(1, -1)}:${found.item}`;
}

export function recentOf(person: string): Recent[] {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(person)) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

/** Notes what is open. Once in the frame. */
export function useRecent(person: string | undefined, address: string) {
  const key = itemAt(address);
  useEffect(() => {
    if (!person || !key) return;
    const rest = recentOf(person).filter((one) => one.key !== key);
    const next = [{ key, at: new Date().toISOString() }, ...rest];
    try {
      localStorage.setItem(keyOf(person), JSON.stringify(next.slice(0, most)));
    } catch {
      // Without a place to keep it, nothing was opened last.
    }
  }, [person, key]);
}
