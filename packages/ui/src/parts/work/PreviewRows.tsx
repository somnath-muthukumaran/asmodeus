import { type ReactNode, useId } from "react";
import { Button } from "../../button/Button.tsx";
import { Flag } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import hidden from "../../visually-hidden.module.css";
import { Written } from "../read/Written.tsx";
import styles from "./PreviewRows.module.css";

export type PreviewOpen = { label: string; onOpen: () => void };

/** One of a few answers to a row, for example Right and Not right. */
export type PreviewChoice = {
  options: { value: string; label: string }[];
  value?: string | undefined;
  onChange: (value: string) => void;
  disabled?: boolean;
};

export type PreviewRow = {
  id: string;
  label: string;
  value?: string;
  /** Below the label, more quietly. */
  line?: string | undefined;
  state?: { tone: Tone; word: string };
  open?: PreviewOpen;
  choice?: PreviewChoice;
};

export type PreviewRowsProps = {
  label: string;
  rows: PreviewRow[];
  open?: PreviewOpen;
  footer?: ReactNode;
  emptyText?: string;
};

export type PreviewBoxProps = {
  label: string;
  open?: PreviewOpen | undefined;
  footer?: ReactNode;
  /** Without rows of its own the content gets room around it. */
  padded?: boolean;
  children?: ReactNode;
};

/** The frame of a preview: what it shows, a way to open it, and a last line. */
export function PreviewBox({
  label,
  open,
  footer,
  padded = false,
  children,
}: PreviewBoxProps) {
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
      {padded ? <div className={styles.content}>{children}</div> : children}
      {footer && <div className={styles.note}>{footer}</div>}
    </section>
  );
}

function Choice({ row, choice }: { row: string; choice: PreviewChoice }) {
  return (
    <fieldset className={styles.choice} disabled={choice.disabled}>
      <legend className={hidden.hidden}>{row}</legend>
      {choice.options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={styles.option}
          aria-pressed={option.value === choice.value}
          onClick={() => choice.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

export function PreviewRows({
  label,
  rows,
  open,
  footer,
  emptyText = "Nothing to show",
}: PreviewRowsProps) {
  return (
    <PreviewBox label={label} open={open} footer={footer}>
      {rows.length === 0 ? (
        <p className={styles.note}>{emptyText}</p>
      ) : (
        <ul className={styles.rows}>
          {rows.map((row) => (
            <li key={row.id} className={styles.row}>
              <span className={styles.text}>
                <strong className={styles.label}>
                  <Written inline text={row.label} />
                </strong>
                {row.value && (
                  <span>
                    {" · "}
                    <Written inline text={row.value} />
                  </span>
                )}
                {row.line && (
                  <span className={styles.line}>
                    <Written inline text={row.line} />
                  </span>
                )}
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
              {row.choice && <Choice row={row.label} choice={row.choice} />}
            </li>
          ))}
        </ul>
      )}
    </PreviewBox>
  );
}
