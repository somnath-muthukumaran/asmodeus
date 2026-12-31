import { Collapsible } from "radix-ui";
import type { ReactNode } from "react";
import { useId } from "react";
import { Avatar } from "../../avatar/Avatar.tsx";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./History.module.css";

export type HistoryRow = {
  id: string;
  /** Whose letters stand in front. */
  person: string;
  /** How the person is called here, for example "You". */
  who: string;
  /** What they did, as the rest of the sentence. */
  text: string;
  place?: string;
  time: string;
  /** Shown when the row is opened. */
  content: ReactNode;
};

export type HistoryProps = {
  days: { id: string; heading: string; rows: HistoryRow[] }[];
};

/** Who did what, day by day. Each row opens. */
export function History({ days }: HistoryProps) {
  return (
    <div className={styles.history}>
      {days.map((day) => (
        <Day key={day.id} heading={day.heading} rows={day.rows} />
      ))}
    </div>
  );
}

function Day({ heading, rows }: { heading: string; rows: HistoryRow[] }) {
  const id = useId();
  return (
    <section className={styles.day} aria-labelledby={id}>
      <h2 id={id} className={styles.heading}>
        {heading}
      </h2>
      <ul className={styles.rows}>
        {rows.map((row) => (
          <li key={row.id} className={styles.row}>
            <Collapsible.Root>
              <Collapsible.Trigger className={styles.trigger}>
                <Avatar name={row.person} />
                <span className={styles.text}>
                  <strong>{row.who}</strong> {row.text}
                </span>{" "}
                {row.place && <span className={styles.note}>{row.place}</span>}{" "}
                <span className={styles.note}>{row.time}</span>
                <Icon name="chevron" className={styles.chevron} />
              </Collapsible.Trigger>
              <Collapsible.Content className={styles.content}>
                {row.content}
              </Collapsible.Content>
            </Collapsible.Root>
          </li>
        ))}
      </ul>
    </section>
  );
}
