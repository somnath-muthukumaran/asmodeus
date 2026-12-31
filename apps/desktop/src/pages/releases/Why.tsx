// A question that needs a reason before it is done.
import { Button, TextArea } from "@asmodeus/ui";
import { useState } from "react";
import { FormDialog } from "../../parts/FormDialog.tsx";
import { useRun } from "../home/useRun.ts";
import styles from "./Releases.module.css";

export function Why({
  title,
  text,
  label,
  placeholder,
  save,
  send,
  onClose,
}: {
  title: string;
  text: string;
  label: string;
  placeholder?: string;
  save: string;
  send: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const { busy, refused, run } = useRun();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const missing = tried && !reason.trim() && "Write something first.";
  const error = missing || refused;
  return (
    <FormDialog
      title={title}
      description={text}
      lost={reason.trim() && !busy ? "Your reason is not sent." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            const said = reason.trim();
            if (!said) return setTried(true);
            run(() => send(said));
          }}
        >
          <TextArea
            label={label}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            {...(placeholder && { placeholder })}
            {...(error && { error })}
          />
          <span className={styles.buttons}>
            <Button type="submit" variant="main" busy={busy}>
              {save}
            </Button>
            <Button onClick={close}>Cancel</Button>
          </span>
        </form>
      )}
    </FormDialog>
  );
}
