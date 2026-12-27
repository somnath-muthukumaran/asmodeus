import { Icon } from "@asmodeus/ui";
import { useId } from "react";
import styles from "./Inbox.module.css";
import type { NewsRow } from "./rows.ts";
import { age, newsWords } from "./words.ts";

/** One update in the reading pane. */
export function Entry({ row, now }: { row: NewsRow; now: number }) {
  const id = useId();
  const { kind, icon, text } = newsWords(row);
  return (
    <section className={styles.entry} aria-labelledby={id}>
      <p className={styles.kind}>
        <Icon name={icon} />
        <span>{kind}</span>
        <span className={styles.age}>{age(row, now)}</span>
      </p>
      <h3 id={id} className={styles.question}>
        {text}
      </h3>
    </section>
  );
}
