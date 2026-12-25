import { type ReactNode, useId } from "react";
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
  /** The line below. */
  text?: string;
  /** The control at the right. It brings its own name. */
  children?: ReactNode;
};

export function SettingsRow({ label, text, children }: SettingsRowProps) {
  return (
    <div className={styles.row}>
      <span className={styles.words}>
        <span className={styles.label}>{label}</span>
        {text && <span className={styles.text}>{text}</span>}
      </span>
      {children && <div className={styles.control}>{children}</div>}
    </div>
  );
}
