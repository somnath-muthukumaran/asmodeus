// The line that says that a task is with this person, and its agent waits.
import type { RunList } from "@asmodeus/contracts";
import { NoticeLink } from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { HandBackDialog } from "../../parts/takeover/HandBackDialog.tsx";
import { since } from "../../parts/takeover/words.ts";
import { useTechnical } from "../../parts/technical.tsx";
import { runName } from "../tickets/ticket/words.ts";

export function WithYou() {
  const { me, go } = useParts();
  const { data } = useLoaded<RunList>("/runs", ["job"]);
  const [technical] = useTechnical();
  const [open, setOpen] = useState<string>();
  const mine = (data?.runs ?? []).filter(
    (run) =>
      run.state === "with_person" && run.byHand?.personId === me.person.id,
  );
  const [first] = mine;
  if (!first) return null;
  const name = `${runName(first, technical)} of ${first.title}`;
  const time = since(first.byHand?.since ?? first.since, new Date());
  const ready = first.byHand?.state === "open";
  const chosen = mine.find((run) => run.jobId === open);
  return (
    <>
      <NoticeLink
        onPress={() =>
          mine.length === 1 && ready
            ? setOpen(first.jobId)
            : go(mine.length === 1 ? `/tickets/${first.number}` : "/running")
        }
      >
        {mine.length > 1
          ? `You have ${mine.length} tasks, and their agents wait`
          : `${time ? "You have had" : "You have"} ${name}${time}, and its agent waits${ready ? ". Hand it back" : ""}`}
      </NoticeLink>
      {chosen && (
        <HandBackDialog
          run={chosen}
          name={name}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
