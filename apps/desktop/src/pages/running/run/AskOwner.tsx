import type { CommandAnswer, RunRow } from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useRun } from "../../home/useRun.ts";
import styles from "../Running.module.css";

/** Who may not steer a run can ask the person who has it. */
export function AskOwner({
  run,
  name,
  who,
}: {
  run: RunRow;
  name: string;
  who: string;
}) {
  const { done } = useParts();
  const { outbox } = useSession();
  const { busy, refused, run: once } = useRun();
  const [sent, setSent] = useState(false);
  const ask = () =>
    once(async () => {
      await outbox.command<CommandAnswer>(
        "/commands/ask-owner",
        { jobId: run.jobId },
        `Asking ${who} about ${name}`,
      );
      setSent(true);
      done(`${who} has your question in Inbox.`);
    });
  return (
    <span className={styles.take}>
      <Button disabled={sent || !!run.asked} busy={busy} onClick={ask}>
        {sent || run.asked ? `Asked ${who}` : `Ask ${who}`}
      </Button>
      {refused && (
        <span role="alert" className={styles.bad}>
          {refused}
        </span>
      )}
    </span>
  );
}
