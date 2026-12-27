import { RadioGroup } from "radix-ui";
import { Icon, type IconName } from "../icon/Icon.tsx";
import styles from "./ViewSwitch.module.css";

export type ViewSwitchProps = {
  /** Read out. It is not shown. */
  label: string;
  /** With an icon, the name is read out and shown on pointing at it. */
  options: { value: string; label: string; icon?: IconName }[];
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
          {...(option.icon && {
            "aria-label": option.label,
            title: option.label,
          })}
        >
          {option.icon ? <Icon name={option.icon} /> : option.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
