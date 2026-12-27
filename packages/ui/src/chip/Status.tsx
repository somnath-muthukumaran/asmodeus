import { cx } from "../cx.ts";
import { requireWord } from "../word.ts";
import styles from "./Chip.module.css";
import type { Tone } from "./tone.ts";

export type StatusProps = { tone: Tone; word: string };

export function Status({
  tone,
  word,
  plain,
}: StatusProps & {
  /** Not in capitals. */
  plain?: boolean;
}) {
  return (
    <span className={cx(styles.status, plain && styles.plain, styles[tone])}>
      {requireWord(word, "Status")}
    </span>
  );
}

export function Flag({ tone, word }: StatusProps) {
  return (
    <span className={cx(styles.flag, styles[tone])}>
      {requireWord(word, "Flag")}
    </span>
  );
}
