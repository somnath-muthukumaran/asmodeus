import type { StageDepth } from "@asmodeus/contracts";
import { ViewSwitch } from "@asmodeus/ui";
import { depths, type StageLine } from "./words.ts";

const options = Object.entries(depths).map(([value, label]) => ({
  value,
  label,
}));

/** How much of a stage runs. Without `onChange` it follows from other lines. */
export function Depth({
  line,
  onChange,
}: {
  line: StageLine;
  onChange: ((depth: StageDepth) => void) | undefined;
}) {
  if (!onChange) return depths[line.depth];
  return (
    <ViewSwitch
      label={`${line.name} runs`}
      options={options}
      value={line.depth}
      onValueChange={(value) => onChange(value as StageDepth)}
    />
  );
}
