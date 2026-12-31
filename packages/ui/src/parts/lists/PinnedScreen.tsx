import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { cx } from "../../cx.ts";
import styles from "./PinnedScreen.module.css";

/** Drawn screens are this wide. Places are measured on it. */
const width = 1280;

export type PinnedScreenPlace = { x: number; y: number };

export type PinnedScreenPin = PinnedScreenPlace & {
  id: string;
  /** On the pin. */
  sign: string;
  /** Read out, for example "Comment 2 by Kim". */
  label: string;
  /** Nothing is left to do about it. */
  quiet?: boolean;
};

export type PinnedScreenProps = {
  /** Read out as the name of the picture. */
  label: string;
  /** Where the drawn screen is served. */
  address?: string | undefined;
  /** Shown on the empty sheet when it is not drawn. */
  empty?: ReactNode;
  /** How much of it shows, in the measure of the screen. */
  height?: number;
  pins?: PinnedScreenPin[];
  chosen?: string | undefined;
  onChoose?: (id: string) => void;
  /** The place of a new pin. While it is set, a click moves it there. */
  placing?: PinnedScreenPlace | undefined;
  onPlace?: (place: PinnedScreenPlace) => void;
  placingLabel?: string;
};

/**
 * A drawn screen as wide as there is room, with pins on it. The screen is a page
 * of its own in a closed frame: it runs nothing and cannot be clicked.
 */
export function PinnedScreen({
  label,
  address,
  empty,
  height = 800,
  pins = [],
  chosen,
  onChoose,
  placing,
  onPlace,
  placingLabel = "Place of the new comment. Move it with the arrow keys",
}: PinnedScreenProps) {
  const sheet = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = sheet.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      if (element.clientWidth) setScale(element.clientWidth / width);
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const put = (x: number, y: number) =>
    onPlace?.({
      x: Math.round(Math.min(Math.max(x, 0), width)),
      y: Math.round(Math.min(Math.max(y, 0), height)),
    });
  const click = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    put((event.clientX - box.left) / scale, (event.clientY - box.top) / scale);
  };
  const move = (event: KeyboardEvent) => {
    const by = event.shiftKey ? 100 : 20;
    const way = {
      ArrowLeft: [-by, 0],
      ArrowRight: [by, 0],
      ArrowUp: [0, -by],
      ArrowDown: [0, by],
    }[event.key];
    if (!way || !placing) return;
    event.preventDefault();
    put(placing.x + (way[0] ?? 0), placing.y + (way[1] ?? 0));
  };
  const at = ({ x, y }: PinnedScreenPlace) => ({
    left: `${(x / width) * 100}%`,
    top: `${(y / height) * 100}%`,
  });

  return (
    <section
      ref={sheet}
      className={styles.sheet}
      style={{ aspectRatio: `${width} / ${height}` }}
      aria-label={label}
    >
      {address ? (
        <iframe
          title={label}
          src={address}
          sandbox=""
          referrerPolicy="no-referrer"
          tabIndex={-1}
          className={styles.frame}
          style={{ width, height, transform: `scale(${scale})` }}
        />
      ) : (
        <div className={styles.nothing}>{empty}</div>
      )}
      {placing && (
        // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the new pin moves with the arrow keys
        <div className={styles.place} onClick={click} />
      )}
      {pins.map(({ id, sign, label: words, quiet, ...place }) => (
        <button
          key={id}
          type="button"
          className={cx(styles.pin, quiet && styles.quiet)}
          style={at(place)}
          aria-label={words}
          title={words}
          aria-pressed={id === chosen}
          onClick={() => onChoose?.(id)}
        >
          {sign}
        </button>
      ))}
      {placing && (
        <button
          type="button"
          className={cx(styles.pin, styles.fresh)}
          style={at(placing)}
          aria-label={placingLabel}
          onKeyDown={move}
        >
          +
        </button>
      )}
    </section>
  );
}
