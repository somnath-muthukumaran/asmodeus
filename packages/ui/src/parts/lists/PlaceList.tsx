import type { ReactNode } from "react";
import { Flag, type FlagProps } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./PlaceList.module.css";

export type PlaceListPlace = {
  id: string;
  name: string;
  flag?: FlagProps;
  /** Below the name, in one line. */
  note?: string;
  /** What else has to be known, such as a warning. */
  more?: ReactNode;
  /** How many comments it has. */
  comments?: number;
  places?: PlaceListPlace[];
};

export type PlaceListProps = {
  title: string;
  places: PlaceListPlace[];
  /** Shows a button for comments on each place. */
  onComment?: (id: string) => void;
  /** The name of that button. */
  commentLabel?: (name: string, comments: number) => string;
  /** The place that is being written about. */
  current?: string | undefined;
  empty?: string;
};

/** Places that stand below each other, all of them in sight. */
export function PlaceList({
  title,
  places,
  onComment,
  commentLabel = (name, comments) =>
    comments ? `Comment on ${name}, ${comments} so far` : `Comment on ${name}`,
  current,
  empty,
}: PlaceListProps) {
  const draw = (list: PlaceListPlace[], level: number) => (
    <ul className={styles.places}>
      {list.map(({ id, name, flag, note, more, comments = 0, places }) => (
        <li key={id}>
          <div
            className={cx(styles.place, id === current && styles.current)}
            style={{ ["--level" as string]: level }}
          >
            <span className={styles.text}>
              <span className={cx(styles.name, !level && styles.top)}>
                {name}
              </span>
              {note && <span className={styles.note}>{note}</span>}
              {more}
            </span>
            {flag && <Flag {...flag} />}
            {onComment && (
              <button
                type="button"
                className={styles.comment}
                aria-label={commentLabel(name, comments)}
                title={commentLabel(name, comments)}
                aria-pressed={id === current}
                onClick={() => onComment(id)}
              >
                <Icon name="chat" />
                {comments > 0 && comments}
              </button>
            )}
          </div>
          {!!places?.length && draw(places, level + 1)}
        </li>
      ))}
    </ul>
  );
  return (
    <section className={styles.list} aria-label={title}>
      <h3 className={styles.title}>{title}</h3>
      {places.length ? (
        draw(places, 0)
      ) : (
        <p className={styles.empty}>{empty}</p>
      )}
    </section>
  );
}
