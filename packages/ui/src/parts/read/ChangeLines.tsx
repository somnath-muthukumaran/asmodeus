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
import { visible } from "./visible.ts";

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

/** Unchanged lines that are not here, so they cannot be opened. */
export type ChangeGap = { kind: "gap"; count: number };

export type ChangeLinesProps = {
  /** Names the lines, for example the file. */
  label: string;
  lines: (ChangeLine | ChangeFold | ChangeGap)[];
  /** Before on the left and after on the right, with long lines broken. */
  split?: boolean;
  /** Only one version, as it is after a change: no numbers of before. */
  single?: boolean;
  gapLabel?: (count: number) => string;
  /** Makes every line number a button. */
  onComment?: (line: ChangeLine) => void;
  commentLabel?: (line: ChangeLine) => string;
  /** Leave out to let every line be commented. */
  canComment?: (line: ChangeLine) => boolean;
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

const skipped = (count: number) =>
  `${count} unchanged ${count === 1 ? "line" : "lines"} not shown`;

/** What was removed stands beside what was added in its place. */
function pairs(lines: ChangeLine[]) {
  const rows: [ChangeLine | undefined, ChangeLine | undefined][] = [];
  let removed: ChangeLine[] = [];
  let added: ChangeLine[] = [];
  const close = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      rows.push([removed[i], added[i]]);
    }
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === "removed") {
      if (added.length) close();
      removed.push(line);
    } else if (line.kind === "added") added.push(line);
    else {
      close();
      rows.push([line, line]);
    }
  }
  close();
  return rows;
}

const keyOf = (line: ChangeLine) => `${line.before}:${line.after}`;
const foldOf = (key: string) => `fold:${key}`;

export function ChangeLines({
  label,
  lines,
  split = false,
  single = false,
  gapLabel = skipped,
  onComment,
  commentLabel = comment,
  canComment = () => true,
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

  const pressable = (line: ChangeLine) => !!onComment && canComment(line);
  // The buttons of the lines and folds, from top to bottom.
  const stops = lines.flatMap((line) => {
    if (line.kind === "gap") return [];
    if (line.kind !== "fold") return pressable(line) ? [keyOf(line)] : [];
    const first = line.lines[0];
    if (!first) return [];
    if (!open.has(keyOf(first))) return [foldOf(keyOf(first))];
    return line.lines.filter(pressable).map(keyOf);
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
        {onComment && press && canComment(line) ? (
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

  const whole = split ? 6 : single ? 3 : 4;
  const row = (line: ChangeLine) => (
    <Fragment key={keyOf(line)}>
      <tr className={styles[line.kind]}>
        {!single && number(line, "before")}
        {number(line, "after")}
        <td className={styles.sign}>
          <span aria-hidden="true">{signs[line.kind]}</span>
          <span className={hidden.hidden}>{words[line.kind]}</span>
        </td>
        <td className={styles.text}>{visible(line.text)}</td>
      </tr>
      {line.below && (
        <tr>
          <td colSpan={whole} className={styles.below}>
            {line.below}
          </td>
        </tr>
      )}
    </Fragment>
  );

  const side = (line: ChangeLine | undefined, at: "before" | "after") => {
    if (!line) return <td colSpan={3} className={styles.none} />;
    const tone = styles[line.kind];
    return (
      <>
        {number(line, at)}
        <td className={`${styles.sign} ${tone}`}>
          <span aria-hidden="true">{signs[line.kind]}</span>
          <span className={hidden.hidden}>{words[line.kind]}</span>
        </td>
        <td className={`${styles.text} ${tone}`}>{visible(line.text)}</td>
      </>
    );
  };

  const draw = (run: ChangeLine[]) =>
    split
      ? pairs(run).map(([before, after]) => (
          <Fragment key={keyOf((before ?? after) as ChangeLine)}>
            <tr>
              {side(before, "before")}
              {side(after, "after")}
            </tr>
            {[...new Set([before, after])].map(
              (line) =>
                line?.below && (
                  <tr key={keyOf(line)}>
                    <td colSpan={6} className={styles.below}>
                      {line.below}
                    </td>
                  </tr>
                ),
            )}
          </Fragment>
        ))
      : run.map(row);

  // The lines between two folds are drawn together, so that they can be paired.
  const body: ReactNode[] = [];
  let run: ChangeLine[] = [];
  const end = () => {
    body.push(...draw(run));
    run = [];
  };
  for (const [at, line] of lines.entries()) {
    if (line.kind === "gap") {
      end();
      body.push(
        <tr key={`gap ${at}`}>
          <td colSpan={whole} className={styles.gap}>
            {gapLabel(line.count)}
          </td>
        </tr>,
      );
    } else if (line.kind !== "fold") run.push(line);
    else {
      const first = line.lines[0];
      if (!first) continue;
      const key = keyOf(first);
      if (open.has(key)) run.push(...line.lines);
      else {
        end();
        body.push(
          <tr key={`fold ${key}`}>
            <td colSpan={whole} className={styles.foldCell}>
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
          </tr>,
        );
      }
    }
  }
  end();

  const heads = [
    ...(single ? [] : [columns.before]),
    columns.after,
    columns.change,
    columns.text,
  ];
  return (
    <section
      ref={region}
      className={styles.lines}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls with the keyboard
      tabIndex={0}
      onKeyDown={move}
    >
      <table
        className={split ? `${styles.table} ${styles.split}` : styles.table}
      >
        {split && (
          <colgroup>
            {["before", "after"].map((at) => (
              <Fragment key={at}>
                <col className={styles.numberColumn} />
                <col className={styles.signColumn} />
                <col />
              </Fragment>
            ))}
          </colgroup>
        )}
        <thead className={hidden.hidden}>
          <tr>
            {(split
              ? [columns.before, columns.change, columns.text].concat(
                  columns.after,
                  columns.change,
                  columns.text,
                )
              : heads
            ).map((name, at) => (
              <th key={at}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </section>
  );
}
