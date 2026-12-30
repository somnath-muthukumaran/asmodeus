// The comments on lines: one that was written, and the field for a new one.
import type { Remark } from "@asmodeus/contracts";
import { Button, LinkButton, TextArea, visible } from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useDraft } from "../../../../lib/drafts.ts";
import { useParts } from "../../../../parts/context.ts";
import { Time } from "../../../../parts/time.tsx";
import styles from "./Changes.module.css";
import type { Remarks } from "./remarks.ts";

export function Comment({
  one,
  remarks,
  place,
}: {
  one: Remark;
  remarks: Remarks;
  /** Said where the comment does not stand under its line. */
  place?: string | undefined;
}) {
  const error = remarks.error(one.id);
  return (
    <div className={styles.finding}>
      <p className={styles.line}>
        <strong>{remarks.nameOf(one.personId)}</strong>
        <span className={styles.quiet}>
          <Time at={one.at} />
          {place && ` · ${place}`}
        </span>
      </p>
      <p className={styles.words}>{visible(one.text)}</p>
      <p className={styles.line}>
        <span className={styles.quiet}>
          {one.sentAt
            ? "The agent has it"
            : "Waits until the ticket is sent back"}
        </span>
        {remarks.mayUndo(one) && (
          <LinkButton
            disabled={remarks.busy || !remarks.online}
            onClick={() => void remarks.takeBack(one.id, one.id)}
          >
            Undo
          </LinkButton>
        )}
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

/** A field for a text about the code, a comment unless it says otherwise. */
export function NewComment({
  draft,
  title,
  label = "Comment",
  placeholder = "Say what should change, or ask why",
  word = "Comment",
  busy,
  disabled,
  error,
  onSend,
  onClose,
}: {
  /** Where what is written is kept. */
  draft: string;
  title: string;
  label?: string;
  placeholder?: string;
  /** On the button that sends it. */
  word?: string;
  busy: boolean;
  disabled: boolean;
  error: string | undefined;
  onSend: (text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const { me } = useParts();
  const text = useDraft(me.person.id, draft, "");
  const [missing, setMissing] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);

  const send = async () => {
    const written = text.value.trim();
    if (!written) return setMissing(true);
    if (disabled || !(await onSend(written))) return;
    text.clear();
    onClose();
  };

  return (
    <form
      className={styles.finding}
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void send();
        }
      }}
    >
      <TextArea
        ref={field}
        label={label}
        placeholder={placeholder}
        maxLength={5000}
        value={text.value}
        {...(missing && { error: "Write something first." })}
        onChange={(event) => {
          setMissing(false);
          text.change(event.target.value);
        }}
      />
      <p className={styles.line}>
        <Button type="submit" variant="main" busy={busy} disabled={disabled}>
          {word}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
      </p>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
