import { cx } from "../../cx.ts";
import hidden from "../../visually-hidden.module.css";
import { Written } from "../read/Written.tsx";
import styles from "./document.module.css";
import { compareParts, type Part } from "./words.ts";

export type ComparedTextProps = {
  before: Part[];
  after: Part[];
  /** Leaves out the parts that are the same, but not the headings above a change. */
  onlyChanges?: boolean;
  words?: { changed: string; added: string; removed: string; none: string };
};

const levelOf = (text = "") => /^ {0,3}(#{1,6})\s/.exec(text)?.[1]?.length ?? 0;

/** Two versions of a document: part by part, and word by word inside a part. */
export function ComparedText({
  before,
  after,
  onlyChanges = false,
  words = {
    changed: "Changed",
    added: "Added",
    removed: "Removed",
    none: "Both versions have the same text.",
  },
}: ComparedTextProps) {
  const all = compareParts(before, after);
  if (all.every((one) => one.kind === "same") && onlyChanges)
    return <p className={styles.note}>{words.none}</p>;
  /** Says where a change stands. */
  const isAbove = (at: number) => {
    const level = levelOf(all[at]?.after);
    if (!level) return false;
    for (const one of all.slice(at + 1)) {
      const next = levelOf(one.after ?? one.before);
      if (one.kind !== "same") return !next || next > level;
      if (next && next <= level) return false;
    }
    return false;
  };
  return (
    <div className={styles.parts}>
      {all
        .filter((one, at) => !onlyChanges || one.kind !== "same" || isAbove(at))
        .map((one) =>
          one.kind === "same" ? (
            <Written key={one.id} text={one.after ?? ""} />
          ) : (
            <section
              key={one.id}
              className={cx(styles.compared, styles[one.kind])}
              aria-label={words[one.kind]}
            >
              <span className={hidden.hidden}>{words[one.kind]}</span>
              <Written
                text={one.after ?? one.before ?? ""}
                {...(one.kind === "changed" &&
                  one.before !== undefined && { since: one.before })}
              />
            </section>
          ),
        )}
    </div>
  );
}
