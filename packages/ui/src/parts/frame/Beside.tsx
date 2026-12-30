import { type ReactNode, useId } from "react";
import { cx } from "../../cx.ts";
import styles from "./Beside.module.css";

export type BesideProps = { label: string; children?: ReactNode };

/** What stands beside a page, in blocks. */
export function Beside({ label, children }: BesideProps) {
  return (
    <aside className={styles.beside} aria-label={label}>
      {children}
    </aside>
  );
}

export type BesideBlockProps = {
  heading: string;
  /** Said when the block has no rows. */
  empty?: string | undefined;
  /** Rows. */
  children?: ReactNode;
  /** Under the rows, for example "Show more". */
  foot?: ReactNode;
};

export function BesideBlock({
  heading,
  empty,
  children,
  foot,
}: BesideBlockProps) {
  const id = useId();
  return (
    <section className={styles.block} aria-labelledby={id}>
      <h2 id={id} className={styles.heading}>
        {heading}
      </h2>
      {empty ? (
        <p className={styles.note}>{empty}</p>
      ) : (
        <ul className={styles.rows}>{children}</ul>
      )}
      {foot}
    </section>
  );
}

export type BesideRowProps = {
  /** An avatar or the like. Without it, a dot stands there. */
  start?: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  end?: ReactNode;
  /** Stands in a box of its own, and has no dot. */
  card?: boolean;
};

export function BesideRow({
  start,
  title,
  note,
  end,
  card = false,
}: BesideRowProps) {
  return (
    <li className={cx(styles.row, card && styles.card)}>
      {start ??
        (card ? null : <span className={styles.dot} aria-hidden="true" />)}
      <span className={styles.words}>
        <span className={styles.title}>{title}</span>
        {note && <span className={styles.note}>{note}</span>}
      </span>
      {end && <span className={styles.note}>{end}</span>}
    </li>
  );
}
