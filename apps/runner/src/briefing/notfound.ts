// What an agent looked for and did not find, from its handover and from searches
// with no hit. Short, so the next agent does not look again.
import type { Handover } from "@asmodeus/contracts";
import type { Step } from "../providers/types.ts";
import { cover } from "../sandbox/secrets.ts";

const said =
  /\b(not found|could not find|did not find|no such|no .{1,60} (found|exists?)|does not exist|is missing)\b/i;
const search = /(^|[|;&(]\s*)(rg|grep|git grep|find|fd|ls)\b/;

export function notFound(
  steps: Step[],
  handover: Handover | undefined,
  given: string[] = [],
): string[] {
  const all = [...given];
  for (const line of [...(handover?.open ?? []), ...(handover?.needs ?? [])])
    if (said.test(line)) all.push(line);
  for (const step of steps) {
    if (step.type !== "command" || step.status === "running") continue;
    // A search ends with 1, or says nothing, when there is no hit.
    const nothing =
      step.exitCode === 1 || (step.output !== undefined && !step.output.trim());
    if (nothing && search.test(step.command))
      all.push(`No hit: ${step.command}`);
  }
  return [
    ...new Set(all.map((one) => cover(one).replace(/\s+/g, " ").slice(0, 200))),
  ].slice(0, 20);
}
