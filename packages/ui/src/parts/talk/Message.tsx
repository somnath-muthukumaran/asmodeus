import type { ReactNode } from "react";
import { Button } from "../../button/Button.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./Message.module.css";

export type MessageProps = {
  from: "person" | "app";
  name: string;
  time?: string;
  children?: ReactNode;
  /** Beside the time, for example "edited". */
  note?: string;
  /** Names of what was attached to it. */
  files?: string[];
  /** Small buttons below it, for example Copy. */
  actions?: { label: string; onSelect: () => void }[];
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
  note,
  files = [],
  actions = [],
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
        {note && <span>{note}</span>}
      </div>
      {children && <div className={styles.text}>{children}</div>}
      {files.length > 0 && (
        <ul className={styles.files} aria-label="Attached">
          {files.map((file, at) => (
            <li key={at} title={file}>
              <Icon name="knowledge" />
              <span className={styles.file}>{file}</span>
            </li>
          ))}
        </ul>
      )}
      {actions.length > 0 && (
        <div className={styles.actions}>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={styles.action}
              onClick={action.onSelect}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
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
