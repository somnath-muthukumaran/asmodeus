import { cx } from "../../cx.ts";
import styles from "./Figures.module.css";

export type FiguresProps = {
  /** Read out as the name of the list. */
  label: string;
  figures: {
    value: string;
    /** What the value counts. */
    text: string;
    tone?: "good" | undefined;
  }[];
};

/** A few numbers that matter, each in a box of its own. */
export function Figures({ label, figures }: FiguresProps) {
  return (
    <ul className={styles.figures} aria-label={label}>
      {figures.map(({ value, text, tone }) => (
        <li key={text} className={styles.figure}>
          <span className={cx(styles.value, tone && styles[tone])}>
            {value}
          </span>{" "}
          <span className={styles.text}>{text}</span>
        </li>
      ))}
    </ul>
  );
}
