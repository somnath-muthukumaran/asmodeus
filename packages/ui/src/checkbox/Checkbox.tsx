import { Checkbox as Radix } from "radix-ui";
import { useId } from "react";
import { Icon } from "../icon/Icon.tsx";
import styles from "./Checkbox.module.css";

export type CheckboxProps = {
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** View only: can be reached and read, not changed. */
  readOnly?: boolean;
};

export function Checkbox({
  label,
  hint,
  checked,
  onCheckedChange,
  disabled = false,
  readOnly,
}: CheckboxProps) {
  const id = useId();
  return (
    <div className={styles.row}>
      <Radix.Root
        id={id}
        className={styles.box}
        checked={checked}
        disabled={disabled}
        aria-readonly={readOnly || undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onCheckedChange={(next) => {
          if (!readOnly) onCheckedChange(next === true);
        }}
      >
        <Radix.Indicator className={styles.mark}>
          <Icon name="approve" />
        </Radix.Indicator>
      </Radix.Root>
      <span className={styles.text}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {hint && (
          <span id={`${id}-hint`} className={styles.hint}>
            {hint}
          </span>
        )}
      </span>
    </div>
  );
}
