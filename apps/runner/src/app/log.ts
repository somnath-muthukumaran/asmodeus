// What the programs of a run write. Settings, passwords and keys are covered
// before any of it is handed out.
import type { ChildProcess } from "node:child_process";
import { cover, covered } from "../sandbox/secrets.ts";

const keptLines = 2000;
const longest = 4000;
const keptText = 64_000;

/** Covers the given values, and what looks like a key. */
export function coverWith(values: Set<string>) {
  return (text: string) => {
    const all = [...values]
      .flatMap((value) => [value, ...value.split(/\r?\n/)])
      .filter((value) => value.length >= 4)
      .sort((a, b) => b.length - a.length);
    let result = text;
    for (const one of all) result = result.replaceAll(one, covered);
    return cover(result);
  };
}

export function createLog(hide: (text: string) => string) {
  const lines: { part: string; text: string }[] = [];
  const keep = (part: string, text: string, own: string[]) => {
    const line =
      text.length > longest
        ? "[a line that is too long was left out]"
        : text.replace(/\r$/, "");
    for (const list of [own, lines] as const) {
      if (list === own) own.push(line);
      else lines.push({ part, text: line });
      if (list.length > keptLines) list.shift();
    }
  };
  return {
    /** Collects the output of one program. */
    follow(part: string, child: ChildProcess) {
      const own: string[] = [];
      let recent = "";
      const flushes: (() => void)[] = [];
      for (const stream of [child.stdout, child.stderr]) {
        let open = "";
        stream?.setEncoding("utf8").on("data", (chunk: string) => {
          recent = (recent + chunk).slice(-keptText);
          const pieces = (open + chunk).split("\n");
          open = pieces.pop() as string;
          if (open.length > longest) open = open.slice(0, longest + 1);
          for (const piece of pieces) keep(part, piece, own);
        });
        flushes.push(() => {
          if (open) keep(part, open, own);
          open = "";
        });
      }
      const ended = new Promise<number>((done) => {
        const closed = new Promise((all) => child.once("close", all));
        const end = async (code: number) => {
          // A program that was left behind can keep the pipes open.
          await Promise.race([
            closed,
            new Promise((late) => setTimeout(late, 500)),
          ]);
          for (const flush of flushes) flush();
          done(code);
        };
        child.once("exit", (code) => void end(code ?? 1));
        child.once("error", (error) => {
          keep(part, error.message, own);
          void end(1);
        });
      });
      return {
        ended,
        wrote: (text: string) => recent.includes(text),
        output: () => hide(own.join("\n")),
        note: (text: string) => keep(part, text, own),
      };
    },
    text: () => hide(lines.map((l) => `${l.part}: ${l.text}`).join("\n")),
  };
}
