import type { ReactNode } from "react";
import { Avatar } from "../../avatar/Avatar.tsx";
import { cx } from "../../cx.ts";
import { requireWord } from "../../word.ts";
import styles from "./Signers.module.css";

export type Signer = {
  id: string;
  name: string;
  /** The whole name behind a word like "You", for the initials and colour. */
  person?: string;
  initials?: string;
  role?: string;
  state: "signed" | "waits" | "stoodIn";
  /** The state in words, for example "has not signed yet". */
  word: string;
};

export type SignersProps = {
  people: Signer[];
  /** For example "1 of 2 signed". */
  summary?: string;
  /** Below the summary, for example a link to the rules. */
  children?: ReactNode;
  label?: string;
};

export function Signers({
  people,
  summary,
  children,
  label = "Who has signed",
}: SignersProps) {
  return (
    <div className={styles.signers}>
      <ul className={styles.people} aria-label={label}>
        {people.map((person) => (
          <li key={person.id} className={styles.person}>
            <Avatar
              name={person.person ?? person.name}
              {...(person.initials && { initials: person.initials })}
            />
            <span className={styles.text}>
              <span className={styles.name}>
                {person.name}
                {person.role && (
                  <span className={styles.role}> {person.role}</span>
                )}
              </span>
              <span className={cx(styles.word, styles[person.state])}>
                {requireWord(person.word, "Signers")}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {(summary || children) && (
        <div className={styles.summary}>
          {summary && <span>{summary}</span>}
          {children}
        </div>
      )}
    </div>
  );
}
