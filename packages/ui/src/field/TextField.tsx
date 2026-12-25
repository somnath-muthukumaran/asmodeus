import type { ComponentProps } from "react";
import styles from "./Field.module.css";
import { Field, type FieldProps } from "./Field.tsx";

export type TextFieldProps = FieldProps &
  Omit<ComponentProps<"input">, "className" | "id">;

export function TextField({
  label,
  hideLabel,
  hint,
  error,
  ...props
}: TextFieldProps) {
  return (
    <Field {...{ label, hideLabel, hint, error }}>
      {(ids) => (
        <span className={styles.box}>
          <input type="text" {...props} {...ids} className={styles.input} />
        </span>
      )}
    </Field>
  );
}
