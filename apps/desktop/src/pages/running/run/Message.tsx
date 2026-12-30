// A line to the agent, while somebody will read it.
import type { Job, RunRow } from "@asmodeus/contracts";
import { MessageBox } from "@asmodeus/ui";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useRun } from "../../home/useRun.ts";
import styles from "./RunPanel.module.css";

/** Why there is no box, where a person could expect one. */
export function whyNoMessage(run: RunRow, startsAgain: boolean) {
  // Its delivery has ended, so nothing can be handed to it.
  if (run.state === "stuck" || run.state === "waiting") {
    return run.decisionId
      ? "This agent waits for the answer above, so it takes no message now."
      : "This agent is waiting, so it takes no message now.";
  }
  if (run.state === "stopped") {
    return `This agent has stopped, so nobody reads a message now.${startsAgain ? " Press Start again first." : ""}`;
  }
  if (run.state === "paused") {
    return "This agent is paused, so nobody reads a message now. Continue it first.";
  }
  if (run.state === "interrupted") {
    return "This agent broke off, so nobody reads a message now.";
  }
  return undefined;
}

export function Message({ run, sent }: { run: RunRow; sent: () => void }) {
  const { me, done } = useParts();
  const { api, outbox, connection } = useSession();
  const text = useDraft(me.person.id, `run/${run.jobId}/message`, "");
  const { busy, refused, run: once } = useRun();
  const send = () =>
    once(async () => {
      await api.request<Job>(`/jobs/${run.jobId}/messages`, {
        method: "POST",
        body: { text: text.value.trim() },
      });
      text.clear();
      done("Sent. The agent reads it at its next checkpoint.");
      sent();
    });
  // It goes on from its last checkpoint. To end it for good is a button above.
  const pause = () =>
    once(async () => {
      await outbox.command(
        "/commands/pause",
        run.taskId
          ? { itemKind: "task", itemId: run.taskId }
          : { itemKind: run.itemKind, itemId: run.itemId },
        "Stopping for now",
      );
      done("Stopped for now. Continue goes on from the last checkpoint.");
      sent();
    });
  return (
    <div className={styles.message}>
      <MessageBox
        label="Message this agent"
        placeholder="Message this agent; it reads it at the next checkpoint"
        value={text.value}
        onValueChange={text.change}
        onSend={send}
        stopLabel="Stop for now"
        {...(!busy && { onStop: pause })}
        busy={busy}
        offline={connection.state !== "online"}
        {...(refused && { error: refused })}
      />
    </div>
  );
}
