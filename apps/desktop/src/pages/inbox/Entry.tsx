import { Icon, type IconName } from "@asmodeus/ui";
import { useId } from "react";
import styles from "./Inbox.module.css";
import type { Row } from "./rows.ts";
import {
  age,
  answered,
  decisionName,
  icons,
  type Names,
  newsWords,
  whoDecides,
} from "./words.ts";

/** One decision or update in the reading pane. */
export function Entry({
  row,
  who,
  now,
}: {
  row: Row;
  who: Names;
  now: number;
}) {
  const id = useId();
  let kind: string;
  let icon: IconName;
  let title: string;
  let text: string;
  let line = "";
  if (row.type === "news") {
    ({ kind, icon, text: title } = newsWords(row));
    text = "";
  } else {
    const { decision } = row.card;
    kind = decisionName(row);
    icon = icons[decision.kind];
    title = decision.question;
    text = decision.reason;
    line = row.open ? whoDecides(row, who) : answered(row, who);
  }
  return (
    <section className={styles.entry} aria-labelledby={id}>
      <p className={styles.kind}>
        <Icon name={icon} />
        <span>{kind}</span>
        <span className={styles.age}>{age(row, now)}</span>
      </p>
      <h3 id={id} className={styles.question}>
        {title}
      </h3>
      {text && <p className={styles.text}>{text}</p>}
      {line && <p className={styles.line}>{line}</p>}
    </section>
  );
}
