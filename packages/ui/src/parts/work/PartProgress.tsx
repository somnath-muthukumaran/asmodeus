import { Progress } from "radix-ui";
import { type ReactNode, useId } from "react";
import { Flag } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import styles from "./PartProgress.module.css";

export type PartProgressProps = {
  /** A part of the work, or a repository. */
  name: string;
  done: number;
  total: number;
  /** For example "2 of 3 merged". */
  countText: string;
  state: { tone: Tone; word: string };
  children?: ReactNode;
};

export function PartProgress({
  name,
  done,
  total,
  countText,
  state,
  children,
}: PartProgressProps) {
  const id = useId();
  const max = Math.max(1, total);
  const value = Math.min(max, Math.max(0, done));
  return (
    <section className={styles.part} aria-labelledby={id}>
      <div className={styles.head}>
        <h3 id={id} className={styles.name} title={name}>
          {name}
        </h3>
        <Flag {...state} />
        <span className={styles.count}>{countText}</span>
      </div>
      <Progress.Root
        className={styles.track}
        value={value}
        max={max}
        aria-label={name}
        getValueLabel={() => countText}
      >
        <Progress.Indicator
          className={cx(styles.bar, styles[state.tone])}
          style={{ width: `${(value / max) * 100}%` }}
        />
      </Progress.Root>
      {children}
    </section>
  );
}
