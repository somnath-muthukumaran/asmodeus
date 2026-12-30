import { Button } from "../../button/Button.tsx";
import styles from "./HowTo.module.css";

export type HowToStep = {
  text: string;
  /** What to paste into a terminal. It may have several lines. */
  command?: string;
};

export type HowToProps = {
  label: string;
  steps: HowToStep[];
  onCopy: (command: string) => void;
  copyLabel?: string;
};

/** What a person does outside the app, one step after the other. */
export function HowTo({
  label,
  steps,
  onCopy,
  copyLabel = "Copy",
}: HowToProps) {
  return (
    <ol className={styles.steps} aria-label={label}>
      {steps.map(({ text, command }, at) => (
        <li key={text} className={styles.step}>
          <span className={styles.number} aria-hidden="true">
            {at + 1}
          </span>
          <div className={styles.words}>
            {text}
            {command && (
              <div className={styles.command}>
                <code className={styles.code}>{command}</code>
                <Button
                  aria-label={`${copyLabel}: ${command.split("\n")[0]}`}
                  onClick={() => onCopy(command)}
                >
                  {copyLabel}
                </Button>
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
