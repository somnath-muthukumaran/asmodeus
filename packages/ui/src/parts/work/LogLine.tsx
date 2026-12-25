import { Flag } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import styles from "./LogLine.module.css";

export type LogLineProps = {
  time: string;
  kind: string;
  text: string;
  /** The word for an error, for example "Failed". Left out for other lines. */
  error?: string;
  details?: string;
  detailsLabel?: string;
};

/** One line of a log. Put the lines in a list. */
export function LogLine({
  time,
  kind,
  text,
  error,
  details,
  detailsLabel = "Details",
}: LogLineProps) {
  return (
    <li className={cx(styles.line, error && styles.bad)}>
      <span className={styles.time}>{time}</span>
      <span className={styles.kind} title={kind}>
        {kind}
      </span>
      <span className={styles.text}>
        {error && <Flag tone="bad" word={error} />} {text}
        {details && (
          <details className={styles.details}>
            <summary className={styles.summary}>{detailsLabel}</summary>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it */}
            <pre tabIndex={0} className={styles.pre}>
              {details}
            </pre>
          </details>
        )}
      </span>
    </li>
  );
}
