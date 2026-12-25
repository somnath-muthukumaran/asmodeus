import { Button } from "../../button/Button.tsx";
import { Flag } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import styles from "./CheckList.module.css";

export type Check = {
  id: string;
  number: string;
  text: string;
  state: { tone: Tone; word: string };
  proof?: { label: string; onOpen: () => void };
};

export type CheckListProps = {
  checks: Check[];
  label?: string;
  emptyText?: string;
};

export function CheckList({
  checks,
  label = "Checks",
  emptyText = "No checks yet",
}: CheckListProps) {
  if (checks.length === 0) return <p className={styles.empty}>{emptyText}</p>;
  return (
    <ul className={styles.list} aria-label={label}>
      {checks.map((check) => (
        <li key={check.id} className={styles.row}>
          <span className={styles.number}>{check.number}</span>
          <span className={styles.text}>{check.text}</span>
          {check.proof && (
            <Button
              variant="quiet"
              aria-label={`${check.proof.label}: ${check.number}`}
              onClick={check.proof.onOpen}
            >
              {check.proof.label}
            </Button>
          )}
          <Flag {...check.state} />
        </li>
      ))}
    </ul>
  );
}
