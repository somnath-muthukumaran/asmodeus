import { cx } from "../cx.ts";
import hidden from "../visually-hidden.module.css";
import { requireWord } from "../word.ts";
import styles from "./Chip.module.css";

export type CountProps = {
  count: number;
  /** The number with its word, for example "6 waiting". */
  label: string;
  /** For what waits for the person reading. */
  waiting?: boolean;
};

export function Count({ count, label, waiting }: CountProps) {
  return (
    <span className={cx(styles.count, waiting && styles.waiting)} title={label}>
      <span aria-hidden="true">{count}</span>
      <span className={hidden.hidden}>{requireWord(label, "Count")}</span>
    </span>
  );
}
