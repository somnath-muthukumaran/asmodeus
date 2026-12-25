import { Switch as Radix } from "radix-ui";
import { useId } from "react";
import { cx } from "../cx.ts";
import hidden from "../visually-hidden.module.css";
import styles from "./Switch.module.css";

export type SwitchProps = {
  label: string;
  hideLabel?: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  readOnly?: boolean;
};

export function Switch({
  label,
  hideLabel,
  checked,
  onCheckedChange,
  disabled = false,
  readOnly,
}: SwitchProps) {
  const id = useId();
  return (
    <span className={styles.row}>
      <label
        htmlFor={id}
        className={cx(styles.label, hideLabel && hidden.hidden)}
      >
        {label}
      </label>
      <Radix.Root
        id={id}
        className={styles.track}
        checked={checked}
        disabled={disabled}
        aria-readonly={readOnly || undefined}
        onCheckedChange={(next) => {
          if (!readOnly) onCheckedChange(next);
        }}
      >
        <Radix.Thumb className={styles.thumb} />
      </Radix.Root>
    </span>
  );
}
