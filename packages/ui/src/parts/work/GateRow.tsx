import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import { requireWord } from "../../word.ts";
import styles from "./GateRow.module.css";

export type GateStep = {
  id: string;
  label: string;
  state: "done" | "now" | "later" | "off";
  /** The state in words, for example "done". */
  word: string;
};

export type GateRowProps = { steps: GateStep[]; label?: string };

export function GateRow({ steps, label = "Steps" }: GateRowProps) {
  return (
    <ol className={styles.row} aria-label={label}>
      {steps.map((step) => (
        <li
          key={step.id}
          className={cx(styles.step, styles[step.state])}
          aria-current={step.state === "now" ? "step" : undefined}
          title={requireWord(step.word, "GateRow")}
        >
          {step.state === "done" && <Icon name="approve" />}
          {step.label}
          <span className={hidden.hidden}>, {step.word}</span>
        </li>
      ))}
    </ol>
  );
}
