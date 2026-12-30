import { type ReactNode, useId } from "react";
import { cx } from "../../cx.ts";
import styles from "./SettingsRow.module.css";

export type SettingsGroupProps = {
  heading?: string;
  /** Settings rows. */
  children?: ReactNode;
};

export function SettingsGroup({ heading, children }: SettingsGroupProps) {
  const id = useId();
  return (
    <div className={styles.group}>
      {heading && (
        <h2 id={id} className={styles.heading}>
          {heading}
        </h2>
      )}
      <div className={styles.box}>{children}</div>
    </div>
  );
}

export type SettingsRowProps = {
  label: string;
  /** Before the words, for example letters in a square. */
  mark?: ReactNode;
  /** The line below. */
  text?: string;
  /** Set when the line says that something is missing or wrong. */
  tone?: "warn" | "bad";
  /** The control at the right. It brings its own name. */
  children?: ReactNode;
  /** Opens below the row, over its whole width. */
  below?: ReactNode;
};

export function SettingsRow({
  label,
  mark,
  text,
  tone,
  children,
  below,
}: SettingsRowProps) {
  return (
    <div className={styles.row}>
      {mark}
      <span className={styles.words}>
        <span className={styles.label}>{label}</span>
        {text && (
          <span className={cx(styles.text, tone && styles[tone])}>{text}</span>
        )}
      </span>
      {children && <div className={styles.control}>{children}</div>}
      {below && <div className={styles.below}>{below}</div>}
    </div>
  );
}
