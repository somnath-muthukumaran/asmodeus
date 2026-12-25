import type { ReactNode } from "react";
import hidden from "../../visually-hidden.module.css";
import styles from "./ScrollTable.module.css";

/** A table that scrolls inside its frame and keeps its head and first column. */
export function ScrollTable({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: named so that it can be reached and scrolled
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys scroll it
    <div role="region" aria-label={label} tabIndex={0} className={styles.frame}>
      <table className={styles.table}>
        <caption className={hidden.hidden}>{label}</caption>
        {children}
      </table>
    </div>
  );
}
