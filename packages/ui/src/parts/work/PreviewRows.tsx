import { type ReactNode, useId } from "react";
import { Button } from "../../button/Button.tsx";
import { Flag } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import styles from "./PreviewRows.module.css";

export type PreviewOpen = { label: string; onOpen: () => void };

export type PreviewRow = {
  id: string;
  label: string;
  value?: string;
  state?: { tone: Tone; word: string };
  open?: PreviewOpen;
};

export type PreviewRowsProps = {
  label: string;
  rows: PreviewRow[];
  open?: PreviewOpen;
  footer?: ReactNode;
  emptyText?: string;
};

export function PreviewRows({
  label,
  rows,
  open,
  footer,
  emptyText = "Nothing to show",
}: PreviewRowsProps) {
  const id = useId();
  return (
    <section className={styles.box} aria-labelledby={id}>
      <div className={styles.head}>
        <h3 id={id} className={styles.title}>
          {label}
        </h3>
        {open && (
          <Button variant="quiet" onClick={open.onOpen}>
            {open.label}
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className={styles.note}>{emptyText}</p>
      ) : (
        <ul className={styles.rows}>
          {rows.map((row) => (
            <li key={row.id} className={styles.row}>
              <span className={styles.text}>
                <strong className={styles.label}>{row.label}</strong>
                {row.value && <span> · {row.value}</span>}
              </span>
              {row.state && <Flag {...row.state} />}
              {row.open && (
                <Button
                  variant="quiet"
                  aria-label={`${row.open.label}: ${row.label}`}
                  onClick={row.open.onOpen}
                >
                  {row.open.label}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {footer && <div className={styles.note}>{footer}</div>}
    </section>
  );
}
