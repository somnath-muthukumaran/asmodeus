import styles from "./Share.module.css";

export type ShareProps = {
  /** From 0 to 1. */
  value: number;
};

/** A part of a whole, as a bar and in words. */
export function Share({ value }: ShareProps) {
  const percent = Math.min(1, Math.max(0, value)) * 100;
  const words = percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
  return (
    <span className={styles.share}>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.bar} style={{ width: `${percent}%` }} />
      </span>
      <span className={styles.value}>{words}</span>
    </span>
  );
}
