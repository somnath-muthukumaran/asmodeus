import { RadioGroup } from "radix-ui";
import styles from "./FigureChoice.module.css";

export type FigureChoiceProps = {
  /** Read out. It is not shown. */
  label: string;
  options: {
    value: string;
    label: string;
    /** The number that matters. */
    figure: string;
    /** The line below. */
    text: string;
  }[];
  value: string;
  onValueChange: (value: string) => void;
};

/** Numbers in boxes beside each other. The chosen one is shown in detail. */
export function FigureChoice({
  label,
  options,
  value,
  onValueChange,
}: FigureChoiceProps) {
  return (
    <RadioGroup.Root
      className={styles.options}
      aria-label={label}
      orientation="horizontal"
      value={value}
      onValueChange={onValueChange}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          className={styles.option}
          value={option.value}
        >
          <span className={styles.label}>{option.label}</span>{" "}
          <span className={styles.figure}>{option.figure}</span>{" "}
          <span className={styles.text}>{option.text}</span>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
