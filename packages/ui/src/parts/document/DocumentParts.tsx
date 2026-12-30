import { type ReactNode, useRef } from "react";
import { IconButton } from "../../button/IconButton.tsx";
import { Written } from "../read/Written.tsx";
import styles from "./document.module.css";
import type { MarkedWords, Part } from "./words.ts";

export type ChosenWords = { partId: string; words: string; before: string };

export type DocumentPartsProps = {
  parts: Part[];
  /** Words with a comment, by the part they stand in. */
  marks?: (MarkedWords & { partId: string })[];
  /** Somebody pressed marked words. */
  onMark?: (id: string) => void;
  /** Somebody chose words to say something about. */
  onChoose?: (chosen: ChosenWords) => void;
  chooseLabel?: string;
  /** What stands below a part, such as a suggestion. */
  below?: (partId: string) => ReactNode;
};

const oneLine = (words: string) => words.replace(/\s+/g, " ").trim();

/** A document whose words can be marked and chosen. */
export function DocumentParts({
  parts,
  marks = [],
  onMark,
  onChoose,
  chooseLabel = "Comment on this part",
  below,
}: DocumentPartsProps) {
  const box = useRef<HTMLDivElement>(null);

  const choose = () => {
    const selection = window.getSelection();
    if (!onChoose || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const from = range.startContainer;
    const part = (from instanceof Element ? from : from.parentElement)?.closest(
      "[data-part]",
    );
    // Words of two parts have no place of their own.
    if (!part || !box.current?.contains(part)) return;
    if (!part.contains(range.endContainer)) return;
    const front = document.createRange();
    front.setStart(part, 0);
    front.setEnd(range.startContainer, range.startOffset);
    const words = oneLine(selection.toString()).slice(0, 2000);
    if (words)
      onChoose({
        partId: part.getAttribute("data-part") ?? "",
        words,
        before: oneLine(front.toString()).slice(-60),
      });
  };

  /** Without a mouse: the first words of the part stand for all of it. */
  const choosePart = (partId: string) => {
    const part = [...(box.current?.querySelectorAll("[data-part]") ?? [])].find(
      (one) => one.getAttribute("data-part") === partId,
    );
    const first =
      part?.querySelector("th, td, li, p, h2, h3, h4, h5, h6, code") ?? part;
    const words = oneLine(first?.textContent ?? "").slice(0, 300);
    if (words) onChoose?.({ partId, words, before: "" });
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the button of each part does the same with the keyboard
    // biome-ignore lint/a11y/useKeyWithClickEvents: marked words are listed as comments, which have buttons
    <div
      ref={box}
      className={styles.parts}
      onMouseUp={choose}
      onClick={(event) => {
        const mark = (event.target as Element).closest("[data-words]");
        const id = mark?.getAttribute("data-words");
        if (id && window.getSelection()?.isCollapsed !== false) onMark?.(id);
      }}
    >
      {parts.map(({ id, text }) => (
        <div key={id} className={styles.row}>
          <div data-part={id}>
            <Written
              text={text}
              marks={marks.filter((mark) => mark.partId === id)}
            />
          </div>
          {onChoose && (
            <IconButton
              icon="chat"
              label={chooseLabel}
              title={chooseLabel}
              className={styles.choose}
              onClick={() => choosePart(id)}
            />
          )}
          {below?.(id)}
        </div>
      ))}
    </div>
  );
}
