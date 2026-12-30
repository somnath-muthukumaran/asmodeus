import type { ReactNode } from "react";
import { Button } from "../../button/Button.tsx";
import { Flag } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./CheckList.module.css";

export type Check = {
  id: string;
  number: string;
  text: string;
  state: { tone: Tone; word: string };
  proof?: { label: string; onOpen: () => void };
  /** Under the text, for example where the check comes from. */
  source?: ReactNode;
  /** Beside the text, for example its test and its evidence. */
  cells?: ReactNode[];
  /** Opens under the row. The label is read out with the number. */
  details?: {
    label: string;
    open: boolean;
    onToggle: () => void;
    content: ReactNode;
  };
};

export type CheckListProps = {
  checks: Check[];
  label?: string;
  emptyText?: string;
  /**
   * The names of the columns, for checks with cells. They stand over the columns
   * where there is room, and are read out with each cell.
   */
  headings?: {
    number: string;
    text: string;
    cells: string[];
    state: string;
  };
};

export function CheckList({
  checks,
  label = "Checks",
  emptyText = "No checks yet",
  headings,
}: CheckListProps) {
  const named = (name: string | undefined) =>
    name && <span className={hidden.hidden}>{name}: </span>;
  if (checks.length === 0) return <p className={styles.empty}>{emptyText}</p>;
  return (
    <ul className={styles.list} aria-label={label}>
      {headings && (
        <li className={cx(styles.full, styles.headings)} aria-hidden="true">
          {[headings.number, headings.text, ...headings.cells].map((name) => (
            <span key={name}>{name}</span>
          ))}
          <span>{headings.state}</span>
        </li>
      )}
      {checks.map(({ details, ...check }) => (
        <li key={check.id} className={styles.item}>
          <div className={cx(styles.row, details && styles.full)}>
            {details ? (
              <button
                type="button"
                className={styles.toggle}
                aria-expanded={details.open}
                aria-label={`${details.label} ${check.number}`}
                onClick={details.onToggle}
              >
                <Icon name="chevron" />
                <span className={styles.number}>{check.number}</span>
              </button>
            ) : (
              <span className={styles.number}>{check.number}</span>
            )}
            <span className={styles.text}>
              {check.text}
              {check.source && <span>{check.source}</span>}
            </span>
            {check.cells?.map((cell, at) => (
              <span key={at} className={styles.cell}>
                {named(headings?.cells[at])}
                {cell}
              </span>
            ))}
            {check.proof && (
              <Button
                variant="quiet"
                aria-label={`${check.proof.label}: ${check.number}`}
                onClick={check.proof.onOpen}
              >
                {check.proof.label}
              </Button>
            )}
            <span className={styles.state}>
              {named(headings?.state)}
              <Flag {...check.state} />
            </span>
          </div>
          {details?.open && (
            <div className={styles.details}>{details.content}</div>
          )}
        </li>
      ))}
    </ul>
  );
}
