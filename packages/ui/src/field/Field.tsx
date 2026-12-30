import { type ReactNode, useId } from "react";
import { cx } from "../cx.ts";
import hidden from "../visually-hidden.module.css";
import styles from "./Field.module.css";

export type FieldProps = {
  label: ReactNode;
  /** The label is still read out. */
  hideLabel?: boolean | undefined;
  hint?: string | undefined;
  error?: string | undefined;
};

export type ControlIds = {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
};

export function Field({
  label,
  hideLabel,
  hint,
  error,
  children,
}: FieldProps & { children: (ids: ControlIds) => ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={styles.field}>
      <label
        htmlFor={id}
        className={cx(styles.label, hideLabel && hidden.hidden)}
      >
        {label}
      </label>
      {children({
        id,
        "aria-describedby": cx(hintId, errorId) || undefined,
        "aria-invalid": error ? true : undefined,
      })}
      {hint && (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} className={styles.error}>
          {error}
        </span>
      )}
    </div>
  );
}
