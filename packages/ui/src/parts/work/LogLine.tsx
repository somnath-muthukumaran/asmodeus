import type { LiHTMLAttributes, ReactNode } from "react";
import { Flag } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import styles from "./LogLine.module.css";

export type LogLineProps = {
  time: string;
  kind: string;
  text: ReactNode;
  /** The word for an error, for example "Failed". Left out for other lines. */
  error?: string | undefined;
  /** A command or a path under the text. */
  code?: string | undefined;
  /** Said at the end of the line, for example how long it took. */
  note?: string | undefined;
  /** A line that stands out: a saved point, a place jumped to, a break. */
  mark?: "point" | "here" | "gap" | undefined;
  /** Buttons that are always there. */
  actions?: ReactNode;
  /** An output. It is plain text, and opens. */
  details?: string | undefined;
  detailsLabel?: string;
  /** Above the output, when it is open. */
  tools?: ReactNode;
  /** Set both when the list keeps what is open. */
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  row?: LiHTMLAttributes<HTMLLIElement> | undefined;
};

/** One line of a log. Put the lines in a list. */
export function LogLine({
  time,
  kind,
  text,
  error,
  code,
  note,
  mark,
  actions,
  details,
  detailsLabel = "Details",
  tools,
  open,
  onOpenChange,
  row,
}: LogLineProps) {
  const shown = onOpenChange === undefined || open;
  return (
    <li
      {...row}
      className={cx(
        styles.line,
        error && styles.bad,
        mark && styles[mark],
        row?.className,
      )}
    >
      <span className={styles.time}>{time}</span>
      <span className={styles.kind} title={kind}>
        {kind}
      </span>
      <span className={styles.text}>
        {error && <Flag tone="bad" word={error} />} {text}
        {code && <code className={styles.code}>{code}</code>}
        {actions && <span className={styles.actions}>{actions}</span>}
        {details !== undefined && (
          <details
            className={styles.details}
            open={onOpenChange && !!open}
            onToggle={(event) => {
              const now = event.currentTarget.open;
              if (now !== !!open) onOpenChange?.(now);
            }}
          >
            <summary className={styles.summary}>{detailsLabel}</summary>
            {shown && (
              <>
                {tools && <div className={styles.actions}>{tools}</div>}
                {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it */}
                <pre tabIndex={0} className={styles.pre}>
                  {details}
                </pre>
              </>
            )}
          </details>
        )}
      </span>
      {note && <span className={styles.note}>{note}</span>}
    </li>
  );
}
