// One thing the Reviewer found. Its place in the code is only for those who
// see the code.

import type { ReviewFinding } from "@asmodeus/contracts";
import { Flag, LinkButton, visible } from "@asmodeus/ui";
import styles from "./Changes.module.css";

export function Finding({
  one,
  technical,
  plain,
  onOpen,
}: {
  one: ReviewFinding;
  technical: boolean;
  plain: (text: string) => string;
  /** Leads to the file. Left out where the file is already shown. */
  onOpen?: (() => void) | undefined;
}) {
  const { text, place, howToSee, blocks } = one.finding;
  const where = one.path
    ? `${one.path.split("/").at(-1)}${one.line ? `:${one.line}` : ""}`
    : place;
  return (
    <div className={styles.finding}>
      <p className={styles.line}>
        <Flag
          tone={blocks ? "bad" : "warn"}
          word={blocks ? "Must fix" : "Worth checking"}
        />
        <span className={styles.quiet}>Reviewer</span>
        {technical &&
          where &&
          (onOpen ? (
            <LinkButton className={styles.where} onClick={onOpen}>
              {visible(where)}
            </LinkButton>
          ) : (
            <span className={styles.where}>{visible(where)}</span>
          ))}
      </p>
      <p className={styles.words}>{technical ? visible(text) : plain(text)}</p>
      {technical && howToSee && (
        <p className={styles.quiet}>How to see it: {visible(howToSee)}</p>
      )}
    </div>
  );
}
