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

export type FlagProps = StatusProps & {
  /** A hint, not a state: only an outline. */
  hint?: boolean;
  /** Shown on pointing at it, for example what "+3" stands for. */
  title?: string;
};

export function Flag({ tone, word, hint, title }: FlagProps) {
  return (
    <span
      className={cx(styles.flag, hint ? styles.hint : styles[tone])}
      title={title}
    >
      {requireWord(word, "Flag")}
    </span>
  );
}
