import { useState } from "react";
import { IconButton } from "../button/IconButton.tsx";
import { cx } from "../cx.ts";
import styles from "./Field.module.css";
import { Field, type FieldProps } from "./Field.tsx";
import number from "./NumberField.module.css";

export type NumberFieldProps = FieldProps & {
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  readOnly?: boolean;
  disabled?: boolean;
};

export function NumberField({
  label,
  hideLabel,
  hint,
  error,
  value,
  onValueChange,
  min = Number.MIN_SAFE_INTEGER,
  max = Number.MAX_SAFE_INTEGER,
  step = 1,
  readOnly,
  disabled,
}: NumberFieldProps) {
  // What is being typed, until it is taken over on leaving the field or Enter.
  const [draft, setDraft] = useState<string>();
  const fixed = readOnly || disabled;

  const set = (next: number) => {
    setDraft(undefined);
    // Rounded, so that steps like 0.1 do not leave a long tail.
    const clamped = Number(Math.min(max, Math.max(min, next)).toFixed(10));
    if (!fixed && clamped !== value) onValueChange(clamped);
  };
  const commit = () => {
    if (draft === undefined) return;
    const typed = Number(draft);
    set(draft.trim() && Number.isFinite(typed) ? typed : value);
  };

  const hasMin = min > Number.MIN_SAFE_INTEGER;
  const hasMax = max < Number.MAX_SAFE_INTEGER;

  return (
    <Field {...{ label, hideLabel, hint, error }}>
      {(ids) => (
        <span className={cx(styles.box, number.number)}>
          <IconButton
            icon="minus"
            label={`Decrease ${label}`}
            disabled={disabled}
            aria-disabled={fixed || value <= min || undefined}
            onClick={() => set(value - step)}
          />
          <input
            {...ids}
            type="text"
            inputMode="decimal"
            role="spinbutton"
            className={cx(styles.input, number.input)}
            value={draft ?? String(value)}
            aria-valuenow={value}
            aria-valuemin={hasMin ? min : undefined}
            aria-valuemax={hasMax ? max : undefined}
            readOnly={readOnly}
            disabled={disabled}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              const to = {
                ArrowUp: value + step,
                ArrowDown: value - step,
                Home: hasMin ? min : undefined,
                End: hasMax ? max : undefined,
              }[event.key];
              if (event.key === "Enter") commit();
              if (to === undefined) return;
              event.preventDefault();
              set(to);
            }}
          />
          <IconButton
            icon="plus"
            label={`Increase ${label}`}
            disabled={disabled}
            aria-disabled={fixed || value >= max || undefined}
            onClick={() => set(value + step)}
          />
        </span>
      )}
    </Field>
  );
}
