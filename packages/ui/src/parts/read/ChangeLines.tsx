import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import { step, useRoving } from "../lists/roving.ts";
import styles from "./ChangeLines.module.css";

export type ChangeLine = {
  kind: "added" | "removed" | "same";
  text: string;
  /** The line number before the change. Added lines have none. */
  before?: number;
  /** The line number after the change. Removed lines have none. */
  after?: number;
  /** Shown under the line, for example its comments. */
  below?: ReactNode;
};

/** A run of unchanged lines that is folded until it is opened. */
export type ChangeFold = { kind: "fold"; lines: ChangeLine[] };

export type ChangeLinesProps = {
  /** Names the lines, for example the file. */
  label: string;
  lines: (ChangeLine | ChangeFold)[];
  /** Makes every line number a button. */
  onComment?: (line: ChangeLine) => void;
  commentLabel?: (line: ChangeLine) => string;
  foldLabel?: (count: number) => string;
  words?: Record<ChangeLine["kind"], string>;
  /** The names of the columns for screen readers. */
  columns?: { before: string; after: string; change: string; text: string };
};

const signs = { added: "+", removed: "−", same: "" };

const comment = (line: ChangeLine) =>
  line.after === undefined
    ? `Comment on removed line ${line.before}`
    : `Comment on line ${line.after}`;

const unfold = (count: number) =>
  `Show ${count} unchanged ${count === 1 ? "line" : "lines"}`;

const keyOf = (line: ChangeLine) => `${line.before}:${line.after}`;
const foldOf = (key: string) => `fold:${key}`;

export function ChangeLines({
  label,
  lines,
  onComment,
  commentLabel = comment,
  foldLabel = unfold,
  words = { added: "Added", removed: "Removed", same: "Same" },
  columns = {
    before: "Before",
    after: "After",
    change: "Change",
    text: "Text",
  },
}: ChangeLinesProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<string>();
  const region = useRef<HTMLElement>(null);

  // The buttons of the lines and folds, from top to bottom.
  const stops = lines.flatMap((line) => {
    if (line.kind !== "fold") return onComment ? [keyOf(line)] : [];
    const first = line.lines[0];
    if (!first) return [];
    if (!open.has(keyOf(first))) return [foldOf(keyOf(first))];
    return onComment ? line.lines.map(keyOf) : [];
  });
  const [stop, setStop] = useRoving(stops);
  const roving = (id: string) => ({
    "data-stop": id,
    tabIndex: id === stop ? 0 : -1,
    onFocus: () => setStop(id),
  });
  // Only from those buttons: what is shown below a line keeps its own keys.
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const from = stops.indexOf(
      (event.target as HTMLElement).dataset.stop ?? "",
    );
    const to = from < 0 ? undefined : step(event.key, from, stops.length);
    if (to === undefined) return;
    event.preventDefault();
    region.current
      ?.querySelector<HTMLElement>(`[data-stop="${stops[to]}"]`)
      ?.focus();
  };

  // The button of the fold is gone, so the focus moves to what it showed.
  useEffect(() => {
    if (opened === undefined) return;
    const button = region.current?.querySelector<HTMLElement>(
      `[data-stop="${opened}"]`,
    );
    (button ?? region.current)?.focus();
    setOpened(undefined);
  }, [opened]);

  const number = (line: ChangeLine, side: "before" | "after") => {
    const value = line[side];
    // The new number is the button; a removed line only has the old one.
    const press = side === (line.after === undefined ? "before" : "after");
    return (
      <td className={styles.number}>
        {onComment && press ? (
          <button
            type="button"
            className={styles.press}
            aria-label={commentLabel(line)}
            title={commentLabel(line)}
            onClick={() => onComment(line)}
            {...roving(keyOf(line))}
          >
            <span className={styles.plus} aria-hidden="true">
              <Icon name="plus" />
            </span>
            {value}
          </button>
        ) : (
          value
        )}
      </td>
    );
  };

  const row = (line: ChangeLine) => (
    <Fragment key={keyOf(line)}>
      <tr className={styles[line.kind]}>
        {number(line, "before")}
        {number(line, "after")}
        <td className={styles.sign}>
          <span aria-hidden="true">{signs[line.kind]}</span>
          <span className={hidden.hidden}>{words[line.kind]}</span>
        </td>
        <td className={styles.text}>{line.text}</td>
      </tr>
      {line.below && (
        <tr>
          <td colSpan={4} className={styles.below}>
            {line.below}
          </td>
        </tr>
      )}
    </Fragment>
  );

  return (
    <section
      ref={region}
      className={styles.lines}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls with the keyboard
      tabIndex={0}
      onKeyDown={move}
    >
      <table className={styles.table}>
        <thead className={hidden.hidden}>
          <tr>
            <th>{columns.before}</th>
            <th>{columns.after}</th>
            <th>{columns.change}</th>
            <th>{columns.text}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            if (line.kind !== "fold") return row(line);
            const first = line.lines[0];
            if (!first) return null;
            const key = keyOf(first);
            if (open.has(key)) return line.lines.map(row);
            return (
              <tr key={`fold ${key}`}>
                <td colSpan={4} className={styles.foldCell}>
                  <button
                    type="button"
                    className={styles.fold}
                    {...roving(foldOf(key))}
                    onClick={() => {
                      setOpen(new Set(open).add(key));
                      setOpened(key);
                    }}
                  >
                    <Icon name="chevron" />
                    {foldLabel(line.lines.length)}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
