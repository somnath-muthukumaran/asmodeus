import { type KeyboardEvent, type ReactNode, useId, useState } from "react";
import { Avatar, type AvatarProps } from "../../avatar/Avatar.tsx";
import { Flag, type FlagProps } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Icon } from "../../icon/Icon.tsx";
import { Progress, type ProgressProps } from "../../progress/Progress.tsx";
import styles from "./Board.module.css";
import { step, toggled, useRoving } from "./roving.ts";

export type BoardCardProps = {
  number?: string;
  tag?: string;
  /** What the tag stands for, for example the whole name of an app. */
  tagName?: string;
  /** A sign before the title, for example that it is a bug. */
  mark?: ReactNode;
  title: string;
  /**
   * Where it stands, in words. "waiting" marks what waits for the reader,
   * "stopped" what cannot go on, and "busy" that somebody works on it.
   */
  line?: { text: string; waiting?: boolean; stopped?: boolean; busy?: boolean };
  flags?: FlagProps[];
  progress?: ProgressProps;
  avatar?: AvatarProps;
  /** What it is about, for example small pictures of screens. */
  pictures?: ReactNode;
  actions?: ReactNode;
  onOpen: () => void;
  tabIndex?: number;
  onFocus?: () => void;
};

export function BoardCard({
  number,
  tag,
  tagName,
  mark,
  title,
  line,
  flags,
  progress,
  avatar,
  pictures,
  actions,
  onOpen,
  tabIndex,
  onFocus,
}: BoardCardProps) {
  return (
    <article
      className={cx(
        styles.card,
        line?.waiting && styles.waiting,
        line?.stopped && styles.stopped,
      )}
    >
      {(number || tag || mark || avatar) && (
        <div className={styles.top}>
          {number && <span className={styles.number}>{number}</span>}
          {tag && (
            <span className={styles.tag} title={tagName}>
              {tag}
            </span>
          )}
          {mark}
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
      {line && (
        <p className={styles.line}>
          {line.busy ? (
            <Spinner />
          ) : (
            <span className={styles.dot} aria-hidden="true" />
          )}
          <span>{line.text}</span>
        </p>
      )}
      {flags && flags.length > 0 && (
        <div className={styles.flags}>
          {flags.map((flag) => (
            <Flag key={flag.word} {...flag} />
          ))}
        </div>
      )}
      {progress && <Progress {...progress} />}
      {pictures && <div className={styles.pictures}>{pictures}</div>}
      {actions && <div className={styles.actions}>{actions}</div>}
    </article>
  );
}

export type BoardCardData = Omit<
  BoardCardProps,
  "onOpen" | "tabIndex" | "onFocus"
> & {
  id: string;
  /** The id of the lane it stands in. */
  lane?: string;
};

export type BoardColumn = {
  id: string;
  title: string;
  tone?: Tone;
  /** Shown when the column has no cards. */
  empty: string;
  /** How many are in it that have no card here. */
  more?: number;
  cards: BoardCardData[];
};

export type BoardLane = {
  id: string;
  title: string;
  line?: string;
  flags?: FlagProps[];
  action?: ReactNode;
  /** Folded when the board opens. */
  folded?: boolean;
};

export type BoardProps = {
  /** Read out as the name of the board. */
  label: string;
  columns: BoardColumn[];
  /** Groups across all columns, each with its own head. */
  lanes?: BoardLane[];
  onOpen: (id: string) => void;
};

export function Board({ label, columns, lanes, onOpen }: BoardProps) {
  const id = useId();
  const [closed, setClosed] = useState(() =>
    (lanes ?? []).filter((lane) => lane.folded).map((lane) => lane.id),
  );
  const [stop, setStop] = useRoving(
    lanes
      ? lanes.flatMap((lane) =>
          closed.includes(lane.id)
            ? []
            : columns.flatMap((column) =>
                column.cards.filter((c) => c.lane === lane.id).map((c) => c.id),
              ),
        )
      : columns.flatMap((column) => column.cards.map((card) => card.id)),
  );

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const from = event.target as HTMLElement;
    if (!from.matches("[data-card]")) return;
    const board = event.currentTarget;
    const lists = columns.map((_, at) => [
      ...board.querySelectorAll<HTMLElement>(
        `[data-column="${at}"] [data-card]`,
      ),
    ]);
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

  const listOf = (cards: BoardCardData[]) => (
    <ul className={styles.cards}>
      {cards.map(({ id: card, lane: _, ...data }) => (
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
  );
  const headOf = (column: BoardColumn, index: number) => (
    <div className={cx(styles.head, styles[column.tone ?? "neutral"])}>
      <h3 id={`${id}-${index}`} className={styles.name}>
        {column.title}
      </h3>
      <span>{column.cards.length + (column.more ?? 0)}</span>
    </div>
  );

  if (lanes) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields
      <div
        role="group"
        aria-label={label}
        className={styles.laned}
        onKeyDown={move}
      >
        <div className={cx(styles.cells, styles.heads)}>
          {columns.map((column, index) => (
            <div key={column.id} className={styles.cell}>
              {headOf(column, index)}
            </div>
          ))}
        </div>
        {lanes.map((lane, at) => {
          const open = !closed.includes(lane.id);
          return (
            <section key={lane.id} aria-labelledby={`${id}-lane-${at}`}>
              <div className={styles.laneHead}>
                <h3 className={styles.name}>
                  <button
                    type="button"
                    id={`${id}-lane-${at}`}
                    className={styles.fold}
                    aria-expanded={open}
                    onClick={() => setClosed((all) => toggled(all, lane.id))}
                  >
                    <Icon
                      name="chevron"
                      className={cx(!open && styles.closed)}
                    />
                    {lane.title}
                  </button>
                </h3>
                {lane.line && (
                  <span className={styles.laneLine}>{lane.line}</span>
                )}
                {lane.flags?.map((flag) => (
                  <Flag key={flag.word} {...flag} />
                ))}
                {lane.action}
              </div>
              {open && (
                <div className={styles.cells}>
                  {columns.map((column, index) => {
                    const cards = column.cards.filter(
                      (card) => card.lane === lane.id,
                    );
                    return (
                      // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields
                      <div
                        key={column.id}
                        role="group"
                        aria-label={column.title}
                        className={cx(
                          styles.cell,
                          cards.length > 0 && styles.body,
                        )}
                        data-column={index}
                      >
                        {cards.length > 0 && listOf(cards)}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    );
  }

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
          {headOf(column, index)}
          <div className={styles.body} data-column={index}>
            {column.cards.length ? (
              listOf(column.cards)
            ) : (
              <p className={styles.empty}>{column.empty}</p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
