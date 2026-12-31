import { cx } from "../../cx.ts";
import styles from "./Figures.module.css";

export type FiguresProps = {
  /** Read out as the name of the list. */
  label: string;
  figures: {
    value: string;
    /** What the value counts. */
    text: string;
    /** One line that says more. */
    note?: string;
    tone?: "good" | "warn" | "bad" | undefined;
    /** Shows what is counted. */
    onClick?: () => void;
  }[];
};

/** A few numbers that matter, each in a box of its own. */
export function Figures({ label, figures }: FiguresProps) {
  return (
    <ul className={styles.figures} aria-label={label}>
      {figures.map(({ value, text, note, tone, onClick }) => {
        const words = (
          <>
            <span className={cx(styles.value, tone && styles[tone])}>
              {value}
            </span>{" "}
            <span className={cx(styles.text, note && styles.named)}>
              {text}
            </span>
            {note && (
              <>
                {" "}
                <span className={styles.note}>{note}</span>
              </>
            )}
          </>
        );
        return onClick ? (
          <li key={text} className={styles.item}>
            <button
              type="button"
              className={cx(styles.figure, styles.press)}
              onClick={onClick}
            >
              {words}
            </button>
          </li>
        ) : (
          <li key={text} className={styles.figure}>
            {words}
          </li>
        );
      })}
    </ul>
  );
}
