import type { ReactNode } from "react";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./TodoRows.module.css";

export type TodoRowsProps = {
  label: string;
  rows: {
    id: string;
    title: string;
    line?: string;
    done: boolean;
    /** Only as long as it is not done. */
    action?: ReactNode;
    /** Only when it is done, for example to open it again. */
    doneAction?: ReactNode;
    /** What stands in it when it is opened. */
    more?: { label: string; content: ReactNode };
  }[];
  /** Beside the number that is done, for example a button to hide it. */
  actions?: ReactNode;
};

/** What there is to do first, with a tick for what is done. */
export function TodoRows({ label, rows, actions }: TodoRowsProps) {
  const next = rows.findIndex((row) => !row.done);
  return (
    <section className={styles.box} aria-label={label}>
      <header className={styles.head}>
        <h2 className={styles.label}>{label}</h2>
        <span className={styles.count} role="status">
          {rows.filter((row) => row.done).length} of {rows.length} done
        </span>
        {actions}
      </header>
      <ol className={styles.rows}>
        {rows.map((row, at) => (
          <li
            key={row.id}
            className={styles.row}
            data-done={row.done || undefined}
            aria-current={at === next ? "step" : undefined}
          >
            <span className={styles.mark} aria-hidden="true">
              {row.done ? <Icon name="approve" /> : at + 1}
            </span>
            <div className={styles.words}>
              <span className={styles.title}>
                {row.title}
                {row.done && <span className={hidden.hidden}> Done</span>}
              </span>
              {row.line && <span className={styles.line}>{row.line}</span>}
              {row.more && (
                <details className={styles.more}>
                  <summary>
                    {row.more.label}
                    <span className={hidden.hidden}>: {row.title}</span>
                  </summary>
                  {row.more.content}
                </details>
              )}
            </div>
            {row.done ? row.doneAction : row.action}
          </li>
        ))}
      </ol>
    </section>
  );
}
