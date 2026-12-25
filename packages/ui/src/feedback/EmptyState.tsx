import type { ReactNode } from "react";
import styles from "./EmptyState.module.css";

export type EmptyStateProps = {
  title: string;
  text?: string;
  action?: ReactNode;
  /** "alert" for something that went wrong. */
  role?: "status" | "alert";
};

export function EmptyState({ title, text, action, role }: EmptyStateProps) {
  return (
    <div className={styles.empty} role={role}>
      <h2 className={styles.title}>{title}</h2>
      {text && <p className={styles.text}>{text}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
