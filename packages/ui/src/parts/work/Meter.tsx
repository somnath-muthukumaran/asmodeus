import { Popover } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "../../button/Button.tsx";
import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./Meter.module.css";

export type MeterProps = {
  /** How many of `most` are in use. */
  value: number;
  most: number;
  /** The same in words, for example "3 of 8 agents working". */
  text: string;
  /** Beside it, for example what it costs now. */
  more?: string | undefined;
  /** The name of what opens. */
  label: string;
  children: ReactNode;
};

const cells = 6;

/** A small measure in the head of a page. It opens what it is made of. */
export function Meter({
  value,
  most,
  text,
  more,
  label,
  children,
}: MeterProps) {
  const full = most > 0 ? Math.ceil((value * cells) / most) : 0;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button className={styles.button}>
          <span className={styles.cells} aria-hidden="true">
            {Array.from({ length: cells }, (_, at) => (
              <span
                key={at}
                className={cx(styles.cell, at < full && styles.full)}
              />
            ))}
          </span>
          {text}
          {more && <span className={styles.more}>· {more}</span>}
          <Icon name="chevron" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className={styles.panel}
          aria-label={label}
          align="end"
          sideOffset={6}
          collisionPadding={8}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export type MeterPartProps = {
  heading: string;
  /** What belongs together, with its number. */
  rows?: { name: string; value: string }[];
  /** One line below. */
  note?: ReactNode;
};

/** One part of what a meter opens. */
export function MeterPart({ heading, rows = [], note }: MeterPartProps) {
  return (
    <section className={styles.part}>
      <h2 className={styles.heading}>{heading}</h2>
      {rows.length > 0 && (
        <dl className={styles.rows}>
          {rows.map((row) => (
            <div key={row.name} className={styles.row}>
              <dt>{row.name}</dt>
              <dd className={styles.value}>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {note && <p className={styles.note}>{note}</p>}
    </section>
  );
}
