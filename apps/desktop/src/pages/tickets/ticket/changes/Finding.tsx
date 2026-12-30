// One thing the Reviewer found, and what a person did with it. Its place in the
// code is only for those who see the code.

import type { ReviewFinding } from "@asmodeus/contracts";
import { Button, Flag, LinkButton, visible } from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import styles from "./Changes.module.css";
import { NewComment } from "./Comments.tsx";
import type { Remarks } from "./remarks.ts";

export function Finding({
  one,
  technical,
  plain,
  onOpen,
  remarks,
}: {
  one: ReviewFinding;
  technical: boolean;
  plain: (text: string) => string;
  /** Leads to the file. Left out where the file is already shown. */
  onOpen?: (() => void) | undefined;
  remarks: Remarks;
}) {
  const { text, place, howToSee, blocks } = one.finding;
  const { remark } = one;
  const where = one.path
    ? `${one.path.split("/").at(-1)}${one.line ? `:${one.line}` : ""}`
    : place;

  // The button that was pressed is gone, so the focus stays on the finding.
  const box = useRef<HTMLDivElement>(null);
  const [pressed, setPressed] = useState<{ had: string | undefined }>();
  useEffect(() => {
    if (!pressed || pressed.had === remark?.id) return;
    setPressed(undefined);
    box.current?.focus();
  }, [pressed, remark?.id]);
  const press = (act: () => Promise<boolean>) => {
    setPressed({ had: remark?.id });
    void act();
  };
  const [dismissing, setDismissing] = useState(false);
  const disabled = remarks.busy || !remarks.online;
  const error = remarks.error(one.id);

  return (
    <div className={styles.finding} ref={box} tabIndex={-1}>
      <p className={styles.line}>
        <Flag
          tone={blocks ? "bad" : "warn"}
          word={blocks ? "Must fix" : "Worth checking"}
        />
        <span className={styles.quiet}>Reviewer</span>
        {technical &&
          where &&
          (onOpen ? (
            <LinkButton className={styles.where} onClick={onOpen}>
              {visible(where)}
            </LinkButton>
          ) : (
            <span className={styles.where}>{visible(where)}</span>
          ))}
      </p>
      <p className={styles.words}>{technical ? visible(text) : plain(text)}</p>
      {technical && howToSee && (
        <p className={styles.quiet}>How to see it: {visible(howToSee)}</p>
      )}
      {remark ? (
        <p className={styles.line}>
          <span className={styles.quiet}>
            {remark.kind === "dismissed"
              ? `Dismissed by ${remarks.nameOf(remark.personId)}${remark.note ? `: ${visible(remark.note)}` : ""}`
              : remark.sentAt
                ? "The agent has it."
                : "Waits until the ticket is sent back"}
          </span>
          {remarks.mayUndo(remark) && (
            <LinkButton
              disabled={disabled}
              onClick={() => press(() => remarks.takeBack(one.id, remark.id))}
            >
              Undo
            </LinkButton>
          )}
        </p>
      ) : dismissing ? (
        <NewComment
          draft={`finding/${one.id}`}
          title="Dismiss this finding"
          label="Why it is fine as it is"
          placeholder=""
          word="Dismiss"
          busy={remarks.busy}
          disabled={disabled}
          error={error}
          onSend={(note) => {
            setPressed({ had: undefined });
            return remarks.settle(one.id, "dismiss", note);
          }}
          onClose={() => {
            setDismissing(false);
            box.current?.focus();
          }}
        />
      ) : (
        remarks.mayRemark && (
          <p className={styles.line}>
            <Button
              disabled={disabled}
              onClick={() => press(() => remarks.settle(one.id, "give"))}
            >
              Ask the agent to fix it
            </Button>
            <Button
              variant="quiet"
              disabled={disabled}
              onClick={() => setDismissing(true)}
            >
              Dismiss
            </Button>
          </p>
        )
      )}
      {error && !dismissing && <p role="alert">{error}</p>}
    </div>
  );
}
