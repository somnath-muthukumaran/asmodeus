import { IconButton } from "../../button/IconButton.tsx";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import { Written } from "../read/Written.tsx";
import styles from "./ChatRows.module.css";

export type ChatRow = {
  id: string;
  title: string;
  /** What was said last, or what happens now. */
  line?: string;
  /** For example "2 h". */
  when: string;
  icon?: IconName;
  /** An agent works on it. */
  busy?: boolean;
  onOpen: () => void;
  /** Takes it off the list. The label names the chat. */
  remove?: { label: string; onPress: () => void };
};

export type ChatRowsProps = { label: string; rows: ChatRow[]; empty?: string };

/** Chats, the newest first. */
export function ChatRows({ label, rows, empty }: ChatRowsProps) {
  if (!rows.length) return <p className={styles.empty}>{empty}</p>;
  return (
    <ul className={styles.rows} aria-label={label}>
      {rows.map(({ id, title, line, when, icon = "chat", ...row }) => (
        <li key={id} className={styles.row}>
          <button type="button" className={styles.open} onClick={row.onOpen}>
            <span className={styles.icon}>
              {row.busy ? <Spinner /> : <Icon name={icon} />}
            </span>
            <span className={styles.text}>
              <span className={styles.title}>{title}</span>
              {line && (
                <span className={styles.line}>
                  <Written inline text={line} />
                </span>
              )}
            </span>
            <span className={styles.when}>{when}</span>
          </button>
          {row.remove && (
            <IconButton
              icon="trash"
              label={row.remove.label}
              title={row.remove.label}
              onClick={row.remove.onPress}
            />
          )}
        </li>
      ))}
    </ul>
  );
}
