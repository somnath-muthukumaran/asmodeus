import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import styles from "./WorkGraph.module.css";

export type WorkGraphBox = {
  id: string;
  name: string;
  /** Its state in words. The colour alone never says it. */
  note: string;
  tone?: Tone;
  /** Somebody works on it now. */
  working?: boolean;
  /** Nobody has begun it. */
  idle?: boolean;
  /** Something that all others are built on. */
  base?: boolean;
  /** Its short name, at the end of the line. */
  code?: string | undefined;
};

export type WorkGraphProps = {
  /** Read out as the name of the graph. */
  label: string;
  /** From left to right. What stands in one can be done at the same time. */
  columns: { title?: string; boxes: WorkGraphBox[] }[];
  /** Lines from one box to the next. A bad one does not go on. */
  lines: { from: string; to: string; bad?: boolean }[];
  /** The box that is open beside it. */
  current?: string | undefined;
  onSelect: (id: string) => void;
};

// In rem, so that it grows with the text.
const box = { width: 11, height: 5.25 };
const step = { x: 13.25, y: 6.25 };

/** Boxes that wait for each other, drawn from left to right. */
export function WorkGraph({
  label,
  columns,
  lines,
  current,
  onSelect,
}: WorkGraphProps) {
  const top = columns.some((column) => column.title) ? 1.75 : 0;
  const rows = Math.max(1, ...columns.map(({ boxes }) => boxes.length));
  const width = Math.max(1, columns.length) * step.x - (step.x - box.width);
  const height = top + rows * step.y - (step.y - box.height);
  const at = new Map(
    columns.flatMap(({ boxes }, x) =>
      boxes.map((one, y) => [
        one.id,
        {
          x: x * step.x,
          // A short column stands in the middle.
          y: top + (y + (rows - boxes.length) / 2) * step.y,
        },
      ]),
    ),
  );
  return (
    <div className={styles.around}>
      <section
        className={styles.graph}
        aria-label={label}
        style={{ width: `${width}rem`, height: `${height}rem` }}
      >
        <svg
          className={styles.lines}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
        >
          {lines.map(({ from, to, bad }) => {
            const a = at.get(from);
            const b = at.get(to);
            if (!a || !b) return null;
            const [x, y] = [a.x + box.width, a.y + box.height / 2];
            const [toX, toY] = [b.x, b.y + box.height / 2];
            const middle = (x + toX) / 2;
            return (
              <path
                key={`${from} ${to}`}
                className={cx(styles.line, bad && styles.broken)}
                d={`M ${x} ${y} C ${middle} ${y} ${middle} ${toY} ${toX} ${toY}`}
              />
            );
          })}
        </svg>
        {columns.map(({ title, boxes }, x) => (
          <div key={title ?? boxes[0]?.id ?? x}>
            {title && (
              <h3 className={styles.title} style={{ left: `${x * step.x}rem` }}>
                {title}
              </h3>
            )}
            {boxes.map((one) => (
              <button
                key={one.id}
                type="button"
                className={cx(
                  styles.box,
                  one.idle && styles.idle,
                  one.base && styles.base,
                  one.tone === "bad" && styles.bad,
                  one.id === current && styles.current,
                )}
                style={{
                  left: `${at.get(one.id)?.x}rem`,
                  top: `${at.get(one.id)?.y}rem`,
                  width: `${box.width}rem`,
                  height: `${box.height}rem`,
                }}
                title={`${one.name}: ${one.note}`}
                aria-pressed={one.id === current}
                onClick={() => onSelect(one.id)}
              >
                <span className={styles.head}>
                  {one.working ? (
                    <Spinner />
                  ) : (
                    <span
                      className={cx(styles.dot, styles[one.tone ?? "neutral"])}
                    />
                  )}
                  <span className={styles.name}>{one.name}</span>
                  {one.code && <span className={styles.code}>{one.code}</span>}
                </span>{" "}
                <span className={styles.note}>{one.note}</span>
              </button>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}
