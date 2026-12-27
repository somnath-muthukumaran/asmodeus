import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./PartPill.module.css";

export type PartPillProps = {
  /** A part of the work, for example "Backend". */
  name: string;
  done: number;
  total: number;
  /** Where it stands. The dot shows the tone, the word is read out. */
  state: { tone: Tone; word: string };
  busy?: boolean;
};

/** A part of the work in few letters, for a row. */
export function PartPill({ name, done, total, state, busy }: PartPillProps) {
  return (
    <span className={styles.pill} title={`${name}: ${state.word}`}>
      {busy ? (
        <Spinner />
      ) : (
        <span
          className={cx(styles.dot, styles[state.tone])}
          aria-hidden="true"
        />
      )}
      <span>{name}</span>
      <span className={hidden.hidden}>, {state.word}, </span>
      <span className={styles.count}>
        {done}/{total}
      </span>
      {total > 0 && done >= total && <Icon name="approve" />}
    </span>
  );
}
