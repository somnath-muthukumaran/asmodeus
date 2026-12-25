import { type KeyboardEvent, type ReactNode, useId } from "react";
import { Avatar, type AvatarProps } from "../../avatar/Avatar.tsx";
import { Flag, type StatusProps } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import { Progress, type ProgressProps } from "../../progress/Progress.tsx";
import styles from "./Board.module.css";
import { step, useRoving } from "./roving.ts";

export type BoardCardProps = {
  number?: string;
  tag?: string;
  title: string;
  /** Where it stands, in words. "waiting" marks what waits for the reader. */
  line?: { text: string; waiting?: boolean };
  flags?: StatusProps[];
  progress?: ProgressProps;
  avatar?: AvatarProps;
  actions?: ReactNode;
  onOpen: () => void;
  tabIndex?: number;
  onFocus?: () => void;
};

export function BoardCard({
  number,
  tag,
  title,
  line,
  flags,
  progress,
  avatar,
  actions,
  onOpen,
  tabIndex,
  onFocus,
}: BoardCardProps) {
  return (
    <article className={cx(styles.card, line?.waiting && styles.waiting)}>
      {(number || tag || avatar) && (
        <div className={styles.top}>
          {number && <span className={styles.number}>{number}</span>}
          {tag && <span className={styles.tag}>{tag}</span>}
          {avatar && (
            <span className={styles.avatar}>
              <Avatar {...avatar} />
            </span>
          )}
        </div>
      )}
      <button
        type="button"
        data-card
        className={styles.open}
        tabIndex={tabIndex}
        onFocus={onFocus}
        onClick={onOpen}
      >
        {title}
      </button>
      {line && <p className={styles.line}>{line.text}</p>}
      {flags && flags.length > 0 && (
        <div className={styles.flags}>
          {flags.map((flag) => (
            <Flag key={flag.word} {...flag} />
          ))}
        </div>
      )}
      {progress && <Progress {...progress} />}
      {actions && <div className={styles.actions}>{actions}</div>}
    </article>
  );
}

export type BoardCardData = Omit<
  BoardCardProps,
  "onOpen" | "tabIndex" | "onFocus"
> & { id: string };

export type BoardColumn = {
  id: string;
  title: string;
  tone?: Tone;
  /** Shown when the column has no cards. */
  empty: string;
  cards: BoardCardData[];
};

export type BoardProps = {
  /** Read out as the name of the board. */
  label: string;
  columns: BoardColumn[];
  onOpen: (id: string) => void;
};

export function Board({ label, columns, onOpen }: BoardProps) {
  const id = useId();
  const [stop, setStop] = useRoving(
    columns.flatMap((column) => column.cards.map((card) => card.id)),
  );

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const from = event.target as HTMLElement;
    if (!from.matches("[data-card]")) return;
    const lists = [
      ...event.currentTarget.querySelectorAll("[data-column]"),
    ].map((list) => [...list.querySelectorAll<HTMLElement>("[data-card]")]);
    const column = lists.findIndex((cards) => cards.includes(from));
    const cards = lists[column] ?? [];
    const index = cards.indexOf(from);
    let to: HTMLElement | undefined;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      // The next column that has a card, at the same height.
      const way = event.key === "ArrowLeft" ? -1 : 1;
      let next = column + way;
      while (lists[next]?.length === 0) next += way;
      to = lists[next]?.[Math.min(index, (lists[next]?.length ?? 1) - 1)];
    } else {
      const at = step(event.key, index, cards.length);
      if (at === undefined) return;
      to = cards[at];
    }
    event.preventDefault();
    to?.focus();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields
    <div
      role="group"
      aria-label={label}
      className={styles.board}
      onKeyDown={move}
    >
      {columns.map((column, index) => (
        <section
          key={column.id}
          className={styles.column}
          aria-labelledby={`${id}-${index}`}
        >
          <div className={cx(styles.head, styles[column.tone ?? "neutral"])}>
            <h3 id={`${id}-${index}`} className={styles.name}>
              {column.title}
            </h3>
            <span>{column.cards.length}</span>
          </div>
          <div className={styles.body} data-column>
            {column.cards.length ? (
              <ul className={styles.cards}>
                {column.cards.map(({ id: card, ...data }) => (
                  <li key={card} className={styles.item}>
                    <BoardCard
                      {...data}
                      tabIndex={card === stop ? 0 : -1}
                      onFocus={() => setStop(card)}
                      onOpen={() => onOpen(card)}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.empty}>{column.empty}</p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
