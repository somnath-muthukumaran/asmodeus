import { useState } from "react";
import { Button } from "../../button/Button.tsx";
import { Flag } from "../../chip/Status.tsx";
import { ConfirmDialog } from "../../dialog/ConfirmDialog.tsx";
import { TextArea } from "../../field/TextArea.tsx";
import { Written } from "../read/Written.tsx";
import styles from "./document.module.css";

export type SuggestedTextProps = {
  who: string;
  why?: string;
  kind: "change" | "add" | "remove";
  /** The text of the part now. */
  was?: string;
  text?: string;
  /** The part has changed since, so it can only be rejected. */
  outdated?: boolean;
  busy?: boolean;
  onAccept?: () => void;
  onReject?: (why: string) => void;
};

/** What somebody would change in a part, with yes and no. */
export function SuggestedText({
  who,
  why,
  kind,
  was = "",
  text = "",
  outdated = false,
  busy = false,
  onAccept,
  onReject,
}: SuggestedTextProps) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const does = {
    change: "suggests this",
    add: "suggests to add this",
    remove: "suggests to remove this",
  }[kind];
  return (
    <section className={styles.suggested} aria-label={`${who} ${does}`}>
      <p className={styles.note}>
        {who} {does}
        {why && ` · ${why}`}
      </p>
      {kind === "remove" ? (
        <div className={styles.removed}>
          <Written text={was} />
        </div>
      ) : (
        <Written text={text} {...(kind === "change" && { since: was })} />
      )}
      {outdated && (
        <p className={styles.note}>
          <Flag tone="neutral" word="Outdated" /> The text has changed since.
        </p>
      )}
      {(onAccept || onReject) && (
        <div className={styles.answers}>
          {onAccept && !outdated && (
            <Button busy={busy} onClick={onAccept}>
              Accept
            </Button>
          )}
          {onReject && (
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => setAsking(true)}
            >
              Reject
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Reject this suggestion?"
        description="The text stays as it is."
        confirmLabel="Reject"
        onConfirm={() => onReject?.(reason.trim())}
      >
        <TextArea
          label="Why, so the agent does not suggest it again"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </ConfirmDialog>
    </section>
  );
}
