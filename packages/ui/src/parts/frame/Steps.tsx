import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./Steps.module.css";

export type StepsProps = {
  label: string;
  steps: string[];
  /** The place of the step that is open. Those before it are done. */
  current: number;
  doneWord?: string;
};

/** Numbered steps in one line. Finished ones have a tick. */
export function Steps({
  label,
  steps,
  current,
  doneWord = "Done",
}: StepsProps) {
  return (
    <ol className={styles.steps} aria-label={label}>
      {steps.map((step, at) => (
        <li
          key={step}
          className={cx(
            styles.step,
            at < current && styles.done,
            at === current && styles.now,
          )}
          aria-current={at === current ? "step" : undefined}
        >
          <span className={styles.mark} aria-hidden="true">
            {at < current ? <Icon name="approve" /> : at + 1}
          </span>
          {step}
          {at < current && <span className={hidden.hidden}>{doneWord}</span>}
        </li>
      ))}
    </ol>
  );
}
