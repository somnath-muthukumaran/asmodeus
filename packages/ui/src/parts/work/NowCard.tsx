import type { ReactNode } from "react";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import styles from "./NowCard.module.css";

export type NowCardProps = {
  /** In one or two words, what this is about, for example "Late". */
  kind: string;
  icon?: IconName;
  tone?: "you" | "bad" | "good" | "quiet";
  /** Something goes on, so a spinner stands in place of the icon. */
  busy?: boolean;
  title: string;
  text?: string;
  /** Beside the kind, for example who decides. */
  aside?: string;
  rows?: {
    id: string;
    title: string;
    line?: string;
    action?: ReactNode;
  }[];
  actions?: ReactNode;
};

/** The one thing that matters now, with what can be done about it. */
export function NowCard({
  kind,
  icon,
  tone = "quiet",
  busy = false,
  title,
  text,
  aside,
  rows = [],
  actions,
}: NowCardProps) {
  return (
    <section className={cx(styles.card, styles[tone])} aria-label={title}>
      <p className={styles.top}>
        <span className={styles.kind}>
          {busy ? <Spinner /> : icon && <Icon name={icon} />}
          {kind}
        </span>
        {aside && <span className={styles.aside}>{aside}</span>}
      </p>
      <h2 className={styles.title}>{title}</h2>
      {text && <p className={styles.text}>{text}</p>}
      {rows.length > 0 && (
        <ul className={styles.rows}>
          {rows.map((row) => (
            <li key={row.id} className={styles.row}>
              <span className={styles.words}>
                <span className={styles.name}>{row.title}</span>
                {row.line && <span className={styles.line}>{row.line}</span>}
              </span>
              {row.action}
            </li>
          ))}
        </ul>
      )}
      {actions && <div className={styles.actions}>{actions}</div>}
    </section>
  );
}
