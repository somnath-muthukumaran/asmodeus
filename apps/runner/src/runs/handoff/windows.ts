// How much of its plan Codex says is used. It writes that into the record of a
// chat, in the home of the run. The other tools do not say it there.
import { glob, open, stat } from "node:fs/promises";
import { join } from "node:path";
import type { PlanWindow } from "@asmodeus/contracts";

const most = 256 * 1024;

/** The agent could have written the record too, so only whole numbers pass. */
function windowOf(value: unknown, now: number): PlanWindow | undefined {
  const one = value as Record<string, unknown> | null | undefined;
  const used = one?.used_percent;
  if (typeof used !== "number" || !(used >= 0)) return undefined;
  const minutes = one?.window_minutes;
  const known =
    typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0;
  const at = one?.resets_at;
  const span = one?.resets_in_seconds;
  const resets =
    typeof at === "number"
      ? at * 1000
      : typeof span === "number"
        ? now + span * 1000
        : undefined;
  return {
    name: !known
      ? "Plan"
      : minutes % 10_080 === 0
        ? minutes === 10_080
          ? "Week"
          : `${minutes / 10_080} weeks`
        : minutes % 1440 === 0
          ? `${minutes / 1440} days`
          : minutes % 60 === 0
            ? `${minutes / 60} hours`
            : `${minutes} minutes`,
    used: Math.min(used / 100, 1),
    ...(known ? { minutes } : {}),
    ...(resets && resets > now && resets < now + 400 * 86_400_000
      ? { resetsAt: new Date(resets).toISOString() }
      : {}),
  };
}

/** The newest numbers in the text of a record. */
export function windowsIn(text: string, now = Date.now()): PlanWindow[] {
  for (const row of text.split("\n").reverse()) {
    if (!row.includes('"rate_limits"')) continue;
    try {
      const limits = JSON.parse(row)?.payload?.rate_limits;
      const found = [limits?.primary, limits?.secondary].flatMap(
        (one) => windowOf(one, now) ?? [],
      );
      if (found.length) return found;
    } catch {
      // The first row can be cut off.
    }
  }
  return [];
}

export async function planWindows(home: string): Promise<PlanWindow[]> {
  let newest: { path: string; time: number } | undefined;
  for await (const name of glob(".codex/sessions/**/*.jsonl", {
    cwd: home,
  })) {
    const path = join(home, name);
    const time = (await stat(path)).mtimeMs;
    if (!newest || time > newest.time) newest = { path, time };
  }
  if (!newest) return [];
  const file = await open(newest.path);
  try {
    const { size } = await file.stat();
    const { buffer, bytesRead } = await file.read({
      buffer: Buffer.alloc(Math.min(size, most)),
      position: Math.max(0, size - most),
    });
    return windowsIn(buffer.toString("utf8", 0, bytesRead));
  } finally {
    await file.close();
  }
}
