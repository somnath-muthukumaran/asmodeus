import { type KeyboardEvent, type ReactNode, useId, useState } from "react";
import { Flag, type FlagProps } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Icon } from "../../icon/Icon.tsx";
import { Progress, type ProgressProps } from "../../progress/Progress.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./RowList.module.css";
import { step, toggled, useRoving } from "./roving.ts";

export type RowListColumn = {
  header: string;
  /** A width of a grid column, for example "9rem". */
  width: string;
  align?: "start" | "end";
};

export type RowListRow = {
  id: string;
  number?: string;
  title: string;
  /** Before all lines of the row, for example the letters of an agent. */
  lead?: ReactNode;
  /** Beside the title, for example what it belongs to. */
  aside?: string;
  /** What goes on, below the title. */
  status?: {
    word: string;
    tone: "bad" | "warn" | "you" | "quiet";
    busy?: boolean;
  };
  /** Marked at its edge, because a person has to look at it. */
  marked?: boolean;
  /** A small sign before the title. It needs its own name. */
  mark?: ReactNode;
  note?: string;
  flags?: FlagProps[];
  /** One for each column. */
  cells?: ReactNode[];
};

export type RowListGroup = {
  id: string;
  /** Without a title the group has no head and cannot be folded. */
  title?: string;
  /** A small heading in capitals, in this colour. */
  tone?: "bad" | "good" | "quiet";
  line?: string;
  flags?: FlagProps[];
  progress?: ProgressProps;
  action?: ReactNode;
  note?: string;
  /** Shown when the group has no rows. */
  empty?: string;
  rows: RowListRow[];
};

export type RowListProps = {
  /** Read out as the name of the list. */
  label: string;
  /** Head of the first column. Without it no heads are shown. */
  titleHeader?: string;
  columns?: RowListColumn[];
  groups: RowListGroup[];
  /** Ids of the folded groups, when the caller holds them. */
  folded?: string[];
  defaultFolded?: string[];
  onFoldedChange?: (folded: string[]) => void;
  /** The row that is open beside the list. */
  current?: string | undefined;
  onOpen: (id: string) => void;
  /** Shown when there is no group. */
  empty?: string;
};

export function RowList({
  label,
  titleHeader,
  columns = [],
  groups,
  folded,
  defaultFolded = [],
  onFoldedChange,
  current,
  onOpen,
  empty,
}: RowListProps) {
  const id = useId();
  const [own, setOwn] = useState(defaultFolded);
  const closed = new Set(folded ?? own);
  const [stop, setStop] = useRoving(
    groups.flatMap((g) =>
      g.title && closed.has(g.id) ? [] : g.rows.map((r) => r.id),
    ),
  );

  if (!groups.length) return <p className={styles.empty}>{empty}</p>;

  const fold = (group: string) => {
    const next = toggled(folded ?? own, group);
    setOwn(next);
    onFoldedChange?.(next);
  };

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const from = event.target as HTMLElement;
    if (!from.matches("[data-row]")) return;
    const rows = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[data-row]"),
    ];
    const to = step(event.key, rows.indexOf(from), rows.length);
    if (to === undefined) return;
    event.preventDefault();
    rows[to]?.focus();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields
    <div
      role="group"
      aria-label={label}
      className={styles.list}
      style={{
        ["--columns" as string]: [
          "minmax(0, 1fr)",
          ...columns.map((c) => c.width),
        ].join(" "),
      }}
      onKeyDown={move}
    >
      {titleHeader && (
        <div className={cx(styles.grid, styles.head)} aria-hidden="true">
          <span>{titleHeader}</span>
          {columns.map((column) => (
            <span
              key={column.header}
              className={column.align === "end" ? styles.end : undefined}
            >
              {column.header}
            </span>
          ))}
        </div>
      )}
      {groups.map((group, index) => {
        // Only a head can fold a group away.
        const open = !group.title || !closed.has(group.id);
        const rows = `${id}-${index}`;
        return (
          <section key={group.id} className={styles.group}>
            {group.title && (
              <>
                <div className={styles.groupHead}>
                  <h3 className={styles.heading}>
                    <button
                      type="button"
                      className={styles.fold}
                      aria-expanded={open}
                      aria-controls={open ? rows : undefined}
                      onClick={() => fold(group.id)}
                    >
                      <Icon
                        name="chevron"
                        className={cx(!open && styles.closed)}
                      />
                      <span
                        className={cx(
                          styles.groupTitle,
                          group.tone && styles.capitals,
                          group.tone && styles[group.tone],
                        )}
                        title={group.title}
                      >
                        {group.title}
                      </span>
                    </button>
                  </h3>
                  {group.line && (
                    <span className={styles.line}>{group.line}</span>
                  )}
                  {group.flags?.map((flag) => (
                    <Flag key={flag.word} {...flag} />
                  ))}
                  <span className={styles.side}>
                    {group.progress && <Progress {...group.progress} />}
                    {group.action}
                  </span>
                </div>
                {group.note && <p className={styles.groupNote}>{group.note}</p>}
              </>
            )}
            {open &&
              (group.rows.length ? (
                <ul
                  id={rows}
                  className={styles.rows}
                  aria-label={group.title ? undefined : label}
                >
                  {group.rows.map((row) => (
                    <li
                      key={row.id}
                      className={cx(
                        styles.grid,
                        styles.row,
                        row.marked && styles.marked,
                        row.id === current && styles.current,
                      )}
                    >
                      <div
                        className={cx(
                          styles.first,
                          row.lead !== undefined && styles.led,
                        )}
                      >
                        {row.lead}
                        <div className={styles.main}>
                          <span className={styles.top}>
                            <button
                              type="button"
                              data-row
                              aria-current={row.id === current || undefined}
                              className={styles.open}
                              tabIndex={row.id === stop ? 0 : -1}
                              onFocus={() => setStop(row.id)}
                              onClick={() => onOpen(row.id)}
                            >
                              {row.number && (
                                <span className={styles.number}>
                                  {row.number}
                                </span>
                              )}
                              {row.number && " "}
                              {row.mark}
                              <span className={styles.title}>{row.title}</span>
                            </button>
                            {row.aside && (
                              <>
                                {" "}
                                <span className={styles.aside}>
                                  {row.aside}
                                </span>
                              </>
                            )}
                          </span>
                          {row.status && (
                            <span
                              className={cx(
                                styles.status,
                                styles[row.status.tone],
                              )}
                            >
                              {row.status.busy ? (
                                <Spinner />
                              ) : (
                                <span
                                  className={styles.dot}
                                  aria-hidden="true"
                                />
                              )}
                              <span>{row.status.word}</span>
                            </span>
                          )}
                          {row.note && (
                            <span className={styles.note}>{row.note}</span>
                          )}
                          {row.flags && row.flags.length > 0 && (
                            <span className={styles.flags}>
                              {row.flags.map((flag) => (
                                <Flag key={flag.word} {...flag} />
                              ))}
                            </span>
                          )}
                        </div>
                      </div>
                      {columns.map((column, at) => (
                        <div
                          key={column.header}
                          className={cx(
                            styles.cell,
                            column.align === "end" && styles.end,
                          )}
                        >
                          <span className={hidden.hidden}>
                            {column.header}:{" "}
                          </span>
                          {row.cells?.[at]}
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <p id={rows} className={styles.empty}>
                  {group.empty}
                </p>
              ))}
          </section>
        );
      })}
    </div>
  );
}
