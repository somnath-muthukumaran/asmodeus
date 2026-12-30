import { RadioGroup } from "radix-ui";
import { useId } from "react";
import { cx } from "../cx.ts";
import styles from "./Choice.module.css";

export type ChoiceOption = {
  value: string;
  label: string;
  /** Further lines under the label. */
  lines?: string[];
  disabled?: boolean;
};

export type ChoiceProps = {
  label: string;
  options: ChoiceOption[];
  value: string;
  onValueChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  readOnly?: boolean;
  /** Small buttons beside each other, for short labels. */
  small?: boolean;
};

export function Choice({
  label,
  options,
  value,
  onValueChange,
  error,
  disabled = false,
  readOnly,
  small = false,
}: ChoiceProps) {
  const id = useId();
  return (
    <div className={styles.group}>
      <span id={id} className={styles.legend}>
        {label}
      </span>
      <RadioGroup.Root
        className={cx(styles.options, small && styles.small)}
        value={value}
        disabled={disabled}
        aria-labelledby={id}
        aria-readonly={readOnly || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onValueChange={(next) => {
          if (!readOnly) onValueChange(next);
        }}
      >
        {options.map((option, index) => {
          const optionId = `${id}-${index}`;
          return (
            <label
              key={option.value}
              htmlFor={optionId}
              className={styles.option}
            >
              <RadioGroup.Item
                id={optionId}
                className={styles.radio}
                value={option.value}
                disabled={option.disabled ?? false}
                aria-labelledby={`${optionId}-label`}
                aria-describedby={
                  option.lines ? `${optionId}-lines` : undefined
                }
              >
                <RadioGroup.Indicator className={styles.dot} />
              </RadioGroup.Item>
              <span className={styles.text}>
                <span id={`${optionId}-label`} className={styles.label}>
                  {option.label}
                </span>
                {option.lines && (
                  <span id={`${optionId}-lines`} className={styles.lines}>
                    {option.lines.map((line) => (
                      <span key={line}>{line}</span>
                    ))}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </RadioGroup.Root>
      {error && (
        <span id={`${id}-error`} className={styles.error}>
          {error}
        </span>
      )}
    </div>
  );
}
