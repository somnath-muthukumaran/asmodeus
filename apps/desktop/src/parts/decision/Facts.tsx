import { PreviewRows } from "@asmodeus/ui";
import type { Ctx } from "./types.ts";
import { kindWords } from "./words.ts";

/** The facts that came with the card, one line each. */
export function Facts({ ctx }: { ctx: Ctx }) {
  const { facts, kind } = ctx.decision;
  if (!facts.length) return null;
  return (
    <PreviewRows
      label={kindWords[kind].facts}
      rows={facts.map((label, at) => ({ id: String(at), label }))}
    />
  );
}
