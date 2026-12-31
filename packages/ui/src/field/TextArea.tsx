import type { ComponentProps } from "react";
import { cx } from "../cx.ts";
import styles from "./Field.module.css";
import { Field, type FieldProps } from "./Field.tsx";

export type TextAreaProps = FieldProps &
  Omit<ComponentProps<"textarea">, "className" | "id"> & {
    /** For code: letters of one width, and long lines are not broken. */
    code?: boolean;
  };

export function TextArea({
  label,
  hideLabel,
  hint,
  error,
  code = false,
  ...props
}: TextAreaProps) {
  return (
    <Field {...{ label, hideLabel, hint, error }}>
      {(ids) => (
        <span className={cx(styles.box, styles.area, code && styles.code)}>
          <textarea
            rows={3}
            {...(code && { wrap: "off", spellCheck: false })}
            {...props}
            {...ids}
            className={styles.input}
          />
        </span>
      )}
    </Field>
  );
}
