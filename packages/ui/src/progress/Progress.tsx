import { Progress as Radix } from "radix-ui";
import styles from "./Progress.module.css";

export type ProgressProps = {
  label: string;
  value: number;
  max?: number;
  /** How far it is in words, for example "3 of 8 steps". */
  valueText: string;
};

export function Progress({
  label,
  value,
  max = 100,
  valueText,
}: ProgressProps) {
  const done = Math.min(max, Math.max(0, value));
  return (
    <div className={styles.progress}>
      <span className={styles.label}>{label}</span>
      <Radix.Root
        className={styles.track}
        value={done}
        max={max}
        aria-label={label}
        getValueLabel={() => valueText}
      >
        <Radix.Indicator
          className={styles.bar}
          style={{ width: `${(done / max) * 100}%` }}
        />
      </Radix.Root>
      <span className={styles.value}>{valueText}</span>
    </div>
  );
}
