import { useEffect, useRef, useState } from "react";
import { Button } from "../../button/Button.tsx";
import { cx } from "../../cx.ts";
import {
  fill,
  measure,
  type PlacedText,
  type ScreenText,
} from "./closedPage.ts";
import styles from "./ScreenTexts.module.css";

export type { ScreenText } from "./closedPage.ts";

/** Drawn screens are this wide. */
const width = 1280;

export type ScreenTextsProps = {
  /** Read out as the name of the picture. */
  label: string;
  /** The file, as text. */
  html: string;
  /** How much of it shows, in the measure of the screen. */
  height?: number;
  /** The texts that are new since the step before. */
  changed?: ScreenText[];
  changedWord?: string;
  chosen?: ScreenText | undefined;
  onChoose?: (text: ScreenText | undefined) => void;
  /** Left out when the texts can only be looked at. */
  onChange?: (text: ScreenText, after: string) => void;
  /** Hands the chosen text over to somebody else. */
  onPoint?: (text: ScreenText) => void;
  editLabel?: string;
  pointLabel?: string;
  busy?: boolean;
};

const same = (a: ScreenText | undefined, b: ScreenText) =>
  a?.text === b.text && a.nth === b.nth;

/**
 * A drawn screen whose texts can be chosen, changed in their place, and handed
 * over. What is new in it is marked. The screen itself runs nothing.
 */
export function ScreenTexts({
  label,
  html,
  height = 800,
  changed = [],
  changedWord = "Changed",
  chosen,
  onChoose,
  onChange,
  onPoint,
  editLabel = "Edit text",
  pointLabel = "Ask about this",
  busy = false,
}: ScreenTextsProps) {
  const sheet = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  const [texts, setTexts] = useState<PlacedText[]>([]);
  const [editing, setEditing] = useState<{ of: ScreenText; words: string }>();
  // Browsers that load the empty page late throw away what was put in before.
  const [loaded, setLoaded] = useState(0);

  useEffect(() => {
    const element = sheet.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      if (element.clientWidth) setScale(element.clientWidth / width);
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  // A late load empties the frame, and another height moves the texts.
  useEffect(() => {
    const page = frame.current?.contentDocument;
    if (!page?.body) return;
    setTexts(measure(page, fill(page, html)));
    setEditing(undefined);
  }, [html, loaded, height]);

  const at = (one: PlacedText) => ({
    left: `${(one.x / width) * 100}%`,
    top: `${(one.y / height) * 100}%`,
    width: `${(one.width / width) * 100}%`,
    height: `${(one.height / height) * 100}%`,
  });
  const keep = () => {
    if (!editing) return;
    const words = editing.words.trim();
    if (words && words !== editing.of.text) onChange?.(editing.of, words);
    setEditing(undefined);
  };
  const edit = (one: ScreenText) =>
    onChange && !busy && setEditing({ of: one, words: one.text });

  return (
    <section
      ref={sheet}
      className={styles.sheet}
      style={{ aspectRatio: `${width} / ${height}` }}
      aria-label={label}
      aria-busy={busy || undefined}
    >
      <iframe
        ref={frame}
        title={label}
        sandbox="allow-same-origin"
        tabIndex={-1}
        inert
        className={styles.frame}
        style={{ width, height, transform: `scale(${scale})` }}
        onLoad={() => setLoaded((n) => n + 1)}
      />
      {texts
        .filter((one) => one.y < height && one.y + one.height > 0)
        .map((one) => {
          const key = `${one.nth} ${one.text}`;
          const isNew = changed.some((other) => same(other, one));
          const isChosen = same(chosen, one);
          if (editing && same(editing.of, one))
            return (
              <span
                key={key}
                className={styles.edit}
                style={{ left: at(one).left, top: at(one).top }}
              >
                <textarea
                  className={styles.field}
                  aria-label={`${editLabel}: ${one.text}`}
                  value={editing.words}
                  rows={2}
                  maxLength={5000}
                  // biome-ignore lint/a11y/noAutofocus: it was opened to write in it
                  autoFocus
                  onChange={(event) =>
                    setEditing({ of: one, words: event.target.value })
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      setEditing(undefined);
                    }
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing &&
                      event.keyCode !== 229
                    ) {
                      event.preventDefault();
                      keep();
                    }
                  }}
                />
                <span className={styles.acts}>
                  <Button variant="main" onClick={keep}>
                    Save
                  </Button>
                  <Button onClick={() => setEditing(undefined)}>Cancel</Button>
                </span>
              </span>
            );
          return (
            <span key={key}>
              <button
                type="button"
                className={cx(styles.text, isNew && styles.changed)}
                style={at(one)}
                aria-label={isNew ? `${one.text}, ${changedWord}` : one.text}
                aria-pressed={isChosen}
                disabled={!onChoose}
                onClick={() => onChoose?.(isChosen ? undefined : one)}
                onDoubleClick={() => edit(one)}
              />
              {isNew && (
                <span
                  aria-hidden="true"
                  className={styles.word}
                  style={{ left: at(one).left, top: at(one).top }}
                >
                  {changedWord}
                </span>
              )}
              {isChosen && (onChange || onPoint) && (
                <span
                  className={styles.edit}
                  style={{
                    left: at(one).left,
                    top: `${((one.y + one.height) / height) * 100}%`,
                  }}
                >
                  <span className={styles.acts}>
                    {onChange && (
                      <Button disabled={busy} onClick={() => edit(one)}>
                        {editLabel}
                      </Button>
                    )}
                    {onPoint && (
                      <Button onClick={() => onPoint(one)}>{pointLabel}</Button>
                    )}
                  </span>
                </span>
              )}
            </span>
          );
        })}
    </section>
  );
}
