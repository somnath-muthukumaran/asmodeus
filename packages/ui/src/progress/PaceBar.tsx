import { cx } from "../cx.ts";
import styles from "./PaceBar.module.css";

export type PaceBarProps = {
  label: string;
  /** Beside the name, for example when it starts again. */
  note?: string | undefined;
  /** 0 to 1. */
  used: number;
  /** 0 to 1: where even use would be now. Left out when nobody knows. */
  pace?: number | undefined;
  paceLabel?: string;
  /** How much is used, in words, for example "42%". */
  valueText: string;
  /** One line below, for example "On pace". */
  text?: string | undefined;
  tone?: "neutral" | "warn" | "bad";
  /** One line, without the text and the mark of the pace. */
  small?: boolean;
};

const percent = (part: number) => `${Math.min(1, Math.max(0, part)) * 100}%`;

/** How much of something limited is used, and whether it will last. */
export function PaceBar({
  label,
  note,
  used,
  pace,
  paceLabel,
  valueText,
  text,
  tone = "neutral",
  small,
}: PaceBarProps) {
  const track = (
    <span className={styles.track} aria-hidden="true">
      <span className={styles.bar} style={{ width: percent(used) }} />
      {pace !== undefined && !small && (
        <span
          className={styles.pace}
          title={paceLabel}
          style={{ left: percent(pace) }}
        />
      )}
    </span>
  );
  return (
    <span className={cx(styles.box, styles[tone], small && styles.small)}>
      <span className={styles.head}>
        <span className={styles.label}>{label}</span>{" "}
        {note && !small && <span className={styles.note}>{note}</span>}{" "}
        {small && track}
        <span className={styles.value}>{valueText}</span>
      </span>
      {!small && track}
      {text && !small && <span className={styles.text}>{text}</span>}
    </span>
  );
}
