import { PreviewRows } from "@asmodeus/ui";
import type { Ctx } from "./types.ts";
import { kindWords, tryName, tryWords } from "./words.ts";

/** What was tried, and the facts that came with the card, one line each. */
export function Facts({ ctx }: { ctx: Ctx }) {
  const { facts, kind, tried = [] } = ctx.decision;
  // The tries have the usual label of a stuck card, so its facts take another.
  const label = tried.length ? "What to know" : kindWords[kind].facts;
  return (
    <>
      {tried.length > 0 && (
        <PreviewRows
          label="What was tried"
          rows={tried.map((one, at) => ({
            id: String(at),
            label: tryName(at),
            value: one.what,
            line: one.result,
            state: { tone: "bad", word: tryWords[one.why] },
          }))}
        />
      )}
      {facts.length > 0 && (
        <PreviewRows
          label={label}
          rows={facts.map((fact, at) => ({ id: String(at), label: fact }))}
        />
      )}
    </>
  );
}
