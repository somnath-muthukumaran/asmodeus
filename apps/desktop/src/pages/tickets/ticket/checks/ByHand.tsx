// A person says that they tried a check, and what they saw.
import type { CheckWithProof, TicketChecks } from "@asmodeus/contracts";
import { Button, TextArea, visible } from "@asmodeus/ui";
import { useRef, useState } from "react";
import { ApiError } from "../../../../app/api.ts";
import { useSession } from "../../../../lib/session.ts";
import { FormDialog } from "../../../../parts/FormDialog.tsx";
import { later, useRun } from "../../../home/useRun.ts";
import styles from "./Checks.module.css";

export const moved =
  "The code has changed since you looked. Look at it again, then send your note.";

export const outOfDate = (reason: unknown) =>
  reason instanceof ApiError && reason.code === "out_of_date";

export function ByHand({
  one,
  commits,
  note,
  onNote,
  onClose,
  onSent,
  reload,
}: {
  one: CheckWithProof;
  /** The code as it was when this was opened. */
  commits: TicketChecks["commits"];
  /** Kept outside, so that closing by mistake does not lose it. */
  note: string;
  onNote: (note: string) => void;
  onClose: () => void;
  onSent: () => void;
  reload: () => void;
}) {
  const { api, outbox } = useSession();
  const { run, busy, waits, refused } = useRun();
  // The code the person has tried: that of the moment they began to write.
  const seen = useRef(commits);
  const [changed, setChanged] = useState(false);
  const send = () => {
    if (!note.trim()) return;
    run(async () => {
      setChanged(false);
      try {
        await outbox.command(
          "/commands/check-by-hand",
          { checkId: one.check.id, note: note.trim(), commits: seen.current },
          `Checking ${one.check.number} by hand`,
        );
      } catch (reason) {
        if (!outOfDate(reason)) throw reason;
        // The code that is there now counts for the next try, and only that: a
        // later one is refused again. Without an answer the old one stays.
        const path = `/tickets/${one.check.ticketId}/checks`;
        await api.request<TicketChecks>(path).then(
          (now) => {
            seen.current = now.commits;
          },
          () => {},
        );
        setChanged(true);
        reload();
        return;
      }
      onSent();
    });
  };
  return (
    <FormDialog
      title="Did it work when you tried it?"
      description="Your name and note are kept as the proof."
      lost={note.trim() ? "Your note is not saved." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <p className={styles.note}>
            {one.check.number} · {visible(one.check.text)}
          </p>
          <TextArea
            label="What did you see?"
            value={note}
            required
            onChange={(event) => onNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                send();
              }
            }}
          />
          {changed && <p role="alert">{moved}</p>}
          {refused && <p role="alert">{refused}</p>}
          {waits && <p role="status">{later}</p>}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              variant="main"
              busy={busy}
              disabled={!note.trim()}
            >
              It works
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
