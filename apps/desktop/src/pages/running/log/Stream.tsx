// What an agent says, thinks and does, live. The whole log is a page of its own.
import type { PersonShort, RunDetail } from "@asmodeus/contracts";
import { PageState, WorkStream } from "@asmodeus/ui";
import { useMemo } from "react";
import { clock, firstName } from "../rows.ts";
import { itemsOf, linesOf } from "./lines.ts";
import { useSteps } from "./useSteps.ts";

/** Lines that are shown here. The older ones are in the log. */
const most = 100;

export function Stream({
  detail,
  people,
}: {
  detail: RunDetail;
  people: PersonShort[];
}) {
  const { run, moments, checkpoints } = detail;
  const working = run.state === "working";
  const { steps, gaps, loaded, deleted, error } = useSteps(run.jobId, working);
  const lines = useMemo(
    () => linesOf({ moments, checkpoints, steps, gaps, every: true }),
    [moments, checkpoints, steps, gaps],
  );
  const now = new Date();
  const older = lines.length - most;
  return (
    <>
      {error && !loaded && (
        <PageState kind="error" title="The steps did not load" text={error} />
      )}
      {deleted && <p>The steps were deleted. The main moments are kept.</p>}
      {older > 0 && <p>{older} earlier steps are in the full log.</p>}
      <WorkStream
        label="What the agent does"
        items={itemsOf(
          lines.slice(-most),
          (at) => clock(at, now),
          (id) => firstName(people, id),
        )}
        {...(working && { now: run.doing ?? "Working" })}
      />
    </>
  );
}
