import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./ReadyList.module.css";

export type ReadyItem = {
  id: string;
  /** Left out when the reason says it all. */
  text?: string;
  /** Why it is not ready. Left out when it is. */
  reason?: string;
};

export type ReadyListProps = {
  items: ReadyItem[];
  label?: string;
  readyWord?: string;
  notReadyWord?: string;
};

export function ReadyList({
  items,
  label = "What is ready",
  readyWord = "Ready",
  notReadyWord = "Not ready because",
}: ReadyListProps) {
  return (
    <ul className={styles.list} aria-label={label}>
      {items.map((item) => (
        <li
          key={item.id}
          className={cx(styles.item, item.reason && styles.missing)}
        >
          <Icon name={item.reason ? "req" : "approve"} />
          <span className={styles.text}>
            {!item.reason && (
              <span className={hidden.hidden}>{readyWord}: </span>
            )}
            {[item.text, item.reason && `${notReadyWord} ${item.reason}`]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
