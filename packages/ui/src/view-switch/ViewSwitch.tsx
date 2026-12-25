import { RadioGroup } from "radix-ui";
import styles from "./ViewSwitch.module.css";

export type ViewSwitchProps = {
  /** Read out. It is not shown. */
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
};

export function ViewSwitch({
  label,
  options,
  value,
  onValueChange,
  disabled = false,
}: ViewSwitchProps) {
  return (
    <RadioGroup.Root
      className={styles.views}
      aria-label={label}
      orientation="horizontal"
      value={value}
      disabled={disabled}
      onValueChange={onValueChange}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          className={styles.view}
          value={option.value}
        >
          {option.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
