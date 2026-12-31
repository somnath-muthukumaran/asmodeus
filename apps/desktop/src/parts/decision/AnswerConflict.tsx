// The yes to one way of settling a conflict, away from its card. It asks once more,
// with a note that goes along.
import type { InboxCard } from "@asmodeus/contracts";
import { Button, Dialog, TextArea } from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useParts } from "../context.ts";
import styles from "./Decision.module.css";
import { useSending } from "./useSending.ts";
import { offerNote } from "./words.ts";

export type ConflictAnswer = "builder" | "hand";

const questions: Record<
  ConflictAnswer,
  { title: string; text: string; yes: string; said: string }
> = {
  builder: {
    title: "Let the Builder fix it?",
    text: "A new run fits this ticket on top of main. It is reviewed again before it merges.",
    yes: "Let the Builder fix it",
    said: "The Builder fixes it.",
  },
  hand: {
    title: "Use this result?",
    text: "Types and tests pass with it. A Reviewer reads it again before the ticket moves on.",
    yes: "Use this result",
    said: "Conflict settled. The ticket runs its checks again.",
  },
};

export function AnswerConflict({
  card,
  what,
  onClose,
  onDone,
  reload,
}: {
  card: InboxCard;
  what: ConflictAnswer;
  onClose: () => void;
  onDone: () => void;
  reload: () => void;
}) {
  const { done } = useParts();
  const [note, setNote] = useState("");
  const words = questions[what];
  const undo = useRef<() => Promise<void>>(undefined);
  const { busy, error, send, dialog } = useSending({
    card,
    decision: card.decision,
    answered: (decision) => {
      const until = decision.effectiveAt;
      undo.current =
        until && new Date(until) > new Date()
          ? () => send("take-back", {})
          : undefined;
    },
    reload,
  });
  const { versions, commits } = card.decision;
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => !open && !busy && onClose()}
        title={words.title}
        description={words.text}
        footer={
          <>
            <Button disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="main"
              busy={busy}
              onClick={() =>
                void send(
                  "decide",
                  {
                    answer: what,
                    ...(note.trim() && { note: note.trim() }),
                    versions,
                    commits,
                  },
                  () => {
                    done(words.said, undo.current);
                    onClose();
                    onDone();
                    reload();
                  },
                )
              }
            >
              {words.yes}
            </Button>
          </>
        }
      >
        <TextArea
          label={offerNote[what] ?? "A note"}
          value={note}
          onChange={({ target }) => setNote(target.value)}
        />
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </Dialog>
      {dialog}
    </>
  );
}
