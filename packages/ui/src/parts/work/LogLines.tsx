// A long log. Only the lines that can be seen are drawn, so that thousands of
// them open and scroll quickly.
import {
  type LiHTMLAttributes,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import styles from "./LogLines.module.css";

export type LogLinesProps = {
  /** The name of the log. */
  label: string;
  /** One for each line, in their order. A key stays with its line. */
  keys: string[];
  /** Draws a line. Give `row` to its `li`. */
  line: (index: number, row: LiHTMLAttributes<HTMLLIElement>) => ReactNode;
  /** Keeps the newest line in view. */
  follow?: boolean;
  /** Says when the person scrolled up, or back to the end. */
  onFollowChange?: (follow: boolean) => void;
  /** The line to bring into view. A new object each time. */
  aim?: { key: string } | undefined;
};

/** A line that was not seen yet counts this high. */
const guess = 32;
const around = 10;

/** The last line that starts at or above a place. */
function lineAt(starts: number[], place: number) {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((starts[middle] as number) <= place) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function LogLines({
  label,
  keys,
  line,
  follow = false,
  onFollowChange,
  aim,
}: LogLinesProps) {
  const box = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const heights = useRef(new Map<string, number>());
  const [measured, setMeasured] = useState(0);
  const [view, setView] = useState({ top: 0, height: 600 });
  const [held, setHeld] = useState<string>();
  const last = useRef(0);
  const aimed = useRef<{ key: string }>(undefined);
  const todo = useRef<{ key: string }>(undefined);

  const starts = useMemo(() => {
    const found = new Array<number>(keys.length + 1);
    let at = 0;
    for (let i = 0; i < keys.length; i++) {
      found[i] = at;
      at += heights.current.get(keys[i] as string) ?? guess;
    }
    found[keys.length] = at;
    return found;
  }, [keys, measured]);
  const total = starts[keys.length] as number;

  const measure = () => {
    const element = box.current;
    if (!element || !list.current) return;
    let changed = false;
    // Lines above that turn out higher or lower would move what is read.
    let shift = 0;
    const first = lineAt(starts, element.scrollTop);
    for (const one of list.current.querySelectorAll<HTMLElement>(
      ":scope > [data-at]",
    )) {
      const at = Number(one.dataset.at);
      const key = keys[at];
      const height = one.offsetHeight;
      if (key === undefined || !height) continue;
      const before = heights.current.get(key) ?? guess;
      if (before === height) continue;
      heights.current.set(key, height);
      changed = true;
      if (at < first) shift += height - before;
    }
    if (shift && !follow) element.scrollTop += shift;
    if (changed) setMeasured((n) => n + 1);
  };

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    measure();
    if (aim && aim !== aimed.current) {
      aimed.current = aim;
      todo.current = aim;
    }
    const wanted = todo.current;
    if (wanted) {
      const at = keys.indexOf(wanted.key);
      if (at >= 0) {
        const place = Math.max(0, (starts[at] as number) - 60);
        element.scrollTop = place;
        const found = list.current?.querySelector<HTMLElement>(
          `:scope > [data-at="${at}"]`,
        );
        if (found) {
          found.focus({ preventScroll: true });
          todo.current = undefined;
        }
        last.current = element.scrollTop;
        if (view.top !== element.scrollTop) {
          setView((old) => ({ ...old, top: element.scrollTop }));
        }
      }
    } else if (follow) {
      element.scrollTop = element.scrollHeight;
      last.current = element.scrollTop;
      const top = Math.max(0, total - view.height);
      if (Math.abs(view.top - top) > 1) setView((old) => ({ ...old, top }));
    }
  });

  // Another width breaks the lines in other places.
  const latest = useRef(measure);
  latest.current = measure;
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const size = () => {
      const height = element.clientHeight || 600;
      setView((old) => (old.height === height ? old : { ...old, height }));
      latest.current();
    };
    size();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(size);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const from = Math.max(0, lineAt(starts, view.top) - around);
  const to = Math.min(
    keys.length,
    lineAt(starts, view.top + view.height) + around + 1,
  );
  const drawn: number[] = [];
  for (let i = from; i < to; i++) drawn.push(i);
  // The line with the focus stays, wherever it is, so that the focus stays.
  const kept = held === undefined ? -1 : keys.indexOf(held);
  if (kept >= 0 && kept < from) drawn.unshift(kept);
  if (kept >= to) drawn.push(kept);

  const lines: ReactNode[] = [];
  let next = 0;
  const space = (until: number) => {
    const height = (starts[until] as number) - (starts[next] as number);
    if (height > 0) {
      lines.push(
        <li
          key={`space-${next === 0 ? "first" : keys[next - 1]}`}
          aria-hidden="true"
          className={styles.space}
          style={{ height }}
        />,
      );
    }
  };
  for (const at of drawn) {
    space(at);
    const key = keys[at] as string;
    lines.push(
      <Row key={key}>
        {line(at, {
          "data-at": at,
          tabIndex: -1,
          "aria-setsize": keys.length,
          "aria-posinset": at + 1,
          onFocus: () => setHeld(key),
          // What opens or closes in a line changes its height.
          onToggle: () => latest.current(),
        } as LiHTMLAttributes<HTMLLIElement>)}
      </Row>,
    );
    next = at + 1;
  }
  space(keys.length);

  return (
    <section
      ref={box}
      className={styles.scroll}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it
      tabIndex={0}
      onScroll={(event) => {
        const element = event.currentTarget;
        const top = element.scrollTop;
        const up = top < last.current - 1;
        last.current = top;
        setView({ top, height: element.clientHeight || 600 });
        const end = element.scrollHeight - top - element.clientHeight < 40;
        if (follow && up && !end) onFollowChange?.(false);
        else if (!follow && !up && end) onFollowChange?.(true);
      }}
    >
      <ul ref={list} className={styles.list}>
        {lines}
      </ul>
    </section>
  );
}

const Row = ({ children }: { children: ReactNode }) => children;
