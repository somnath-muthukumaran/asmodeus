import { cx } from "../cx.ts";
import styles from "./Mark.module.css";

export type MarkProps = {
  /** One to three letters. */
  text: string;
  /** The whole name, for the pointer and for screen readers. */
  name?: string;
  size?: "small" | "default" | "large";
  tone?: "quiet" | "strong";
  /** For what is told apart by its colour too, such as kinds of agents. */
  colour?: MarkColour;
};

export type MarkColour =
  "blue" | "green" | "amber" | "violet" | "olive" | "grey";

/** The letters of an app or an organisation in a square. */
export function Mark({
  text,
  name,
  size = "default",
  tone = "quiet",
  colour,
}: MarkProps) {
  return (
    <span
      className={cx(styles.mark, styles[size], styles[colour ?? tone])}
      title={name}
      {...(name
        ? { role: "img", "aria-label": name }
        : { "aria-hidden": true })}
    >
      {text}
    </span>
  );
}

/** "Payments Platform" is PP, "Sandbox" is SA. */
export function lettersOf(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? words.slice(0, 2).map((word) => [...word][0])
      : [...(words[0] ?? "")].slice(0, 2);
  return letters.join("").toUpperCase();
}
