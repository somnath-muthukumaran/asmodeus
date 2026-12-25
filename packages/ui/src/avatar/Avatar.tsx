import { cx } from "../cx.ts";
import { requireWord } from "../word.ts";
import styles from "./Avatar.module.css";

const colours = [
  styles.blue,
  styles.violet,
  styles.teal,
  styles.green,
  styles.olive,
  styles.grey,
];

export type AvatarProps = {
  name: string;
  /** Taken from the name when left out. */
  initials?: string;
};

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  const letters =
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words.at(-1)?.[0] ?? ""}`
      : name.trim().slice(0, 2);
  return letters.toUpperCase();
}

export function Avatar({ name, initials }: AvatarProps) {
  // The same name always gets the same colour.
  let sum = 0;
  for (const letter of name) sum += letter.codePointAt(0) ?? 0;
  return (
    <span
      className={cx(styles.avatar, colours[sum % colours.length])}
      role="img"
      aria-label={requireWord(name, "Avatar")}
      title={name}
    >
      {initials ?? initialsOf(name)}
    </span>
  );
}
