import type { ComponentProps } from "react";
import { cx } from "../cx.ts";
import styles from "./Field.module.css";
import { Field, type FieldProps } from "./Field.tsx";

export type TextAreaProps = FieldProps &
  Omit<ComponentProps<"textarea">, "className" | "id">;

export function TextArea({
  label,
  hideLabel,
  hint,
  error,
  ...props
}: TextAreaProps) {
  return (
    <Field {...{ label, hideLabel, hint, error }}>
      {(ids) => (
        <span className={cx(styles.box, styles.area)}>
          <textarea rows={3} {...props} {...ids} className={styles.input} />
        </span>
      )}
    </Field>
  );
}
