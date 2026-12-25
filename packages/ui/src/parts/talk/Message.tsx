import type { ReactNode } from "react";
import { Button } from "../../button/Button.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import styles from "./Message.module.css";

export type MessageProps = {
  from: "person" | "app";
  name: string;
  time?: string;
  children?: ReactNode;
  state?: "writing" | "failed";
  writingWord?: string;
  failedWord?: string;
  retryLabel?: string;
  onRetry?: () => void;
};

export function Message({
  from,
  name,
  time,
  children,
  state,
  writingWord = "Writing",
  failedWord = "Not sent",
  retryLabel = "Try again",
  onRetry,
}: MessageProps) {
  return (
    <article
      className={cx(styles.message, styles[from])}
      aria-label={time ? `${name}, ${time}` : name}
      aria-busy={state === "writing" || undefined}
    >
      <div className={styles.head}>
        <span>{name}</span>
        {time && <span>{time}</span>}
      </div>
      {children && <div className={styles.text}>{children}</div>}
      {state === "writing" && (
        <div role="status" className={styles.writing}>
          <Spinner />
          {writingWord}
        </div>
      )}
      {state === "failed" && (
        <div className={styles.failed}>
          <span role="alert">{failedWord}</span>
          {onRetry && <Button onClick={onRetry}>{retryLabel}</Button>}
        </div>
      )}
    </article>
  );
}
