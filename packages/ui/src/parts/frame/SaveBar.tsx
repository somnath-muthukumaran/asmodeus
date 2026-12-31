import type { ReactNode } from "react";
import { cx } from "../../cx.ts";
import styles from "./SaveBar.module.css";

export type SaveBarProps = {
  /** What is not saved, for example "Unsaved changes to the greenhouse". */
  title: string;
  /** What saving does, or why it cannot be done yet. */
  text?: string | undefined;
  tone?: "bad" | undefined;
  /** The buttons. The one that saves stands last. */
  children: ReactNode;
};

/** Stays at the bottom of a page while something on it is not saved. */
export function SaveBar({ title, text, tone, children }: SaveBarProps) {
  return (
    <section className={styles.bar} aria-label="Unsaved changes">
      <div className={styles.words}>
        <span className={styles.title}>{title}</span>
        {text && (
          <span
            className={cx(styles.text, tone && styles[tone])}
            role={tone && "alert"}
          >
            {text}
          </span>
        )}
      </div>
      <div className={styles.buttons}>{children}</div>
    </section>
  );
}
