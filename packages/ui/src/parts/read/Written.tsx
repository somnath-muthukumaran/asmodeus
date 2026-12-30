import Markdown, { type Components } from "react-markdown";
import gfm from "remark-gfm";
import { cx } from "../../cx.ts";
import { type MarkedWords, markWords, showChanges } from "../document/words.ts";
import styles from "./DocumentText.module.css";
import { noHtml } from "./html.ts";

export type WrittenProps = {
  /** Markdown, as a document or an agent wrote it. */
  text: string;
  /** For one line or a few words: no paragraphs, lists or other blocks. */
  inline?: boolean;
  /** Marks these words, for example those with a comment. */
  marks?: MarkedWords[];
  /** Shows what changed since this text. */
  since?: string;
};

/** The settings at the start of a file, which are not part of its text. */
const front =
  /^\uFEFF?---[ \t]*\r?\n(?=[\w-]+[ \t]*:|---)(?:[\s\S]*?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** "1986. A year" in a short text is not a list that loses its number. */
const numbers = /^([ \t]*\d+)([.)])(?=\s)/gm;

const parts: Components = {
  // No link is made: a press on one would leave the app.
  a: ({ href = "", children }) => {
    const words = [children].flat().join("");
    const address = href.replace(/^mailto:/i, "");
    const shown =
      /^(https?|mailto):/i.test(href) &&
      ![words, `http://${words}`].includes(address);
    return (
      <>
        {children}
        {shown && ` (${address})`}
      </>
    );
  },
  // No picture is loaded.
  img: ({ alt }) => alt,
  // The page has the only first heading.
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h6>{children}</h6>,
  input: ({ checked = false }) => (
    <input
      type="checkbox"
      checked={checked}
      disabled
      aria-label={checked ? "Done" : "Not done"}
    />
  ),
};

const phrases = ["a", "br", "code", "del", "em", "img", "strong"];

/** Formatted text. HTML that stands in it is left out. */
export function Written({ text, inline = false, marks, since }: WrittenProps) {
  const changes = [
    ...(since === undefined ? [] : [() => showChanges(since)]),
    ...(marks?.length ? [() => markWords(marks)] : []),
  ];
  const made = (
    <Markdown
      remarkPlugins={[gfm, noHtml]}
      rehypePlugins={changes}
      components={parts}
      {...(inline && { allowedElements: phrases, unwrapDisallowed: true })}
    >
      {inline ? text.replace(numbers, "$1\\$2") : text.replace(front, "")}
    </Markdown>
  );
  if (inline) return made;
  return <div className={cx(styles.document, styles.written)}>{made}</div>;
}
