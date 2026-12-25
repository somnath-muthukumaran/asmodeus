import type { ReactNode } from "react";
import styles from "./TalkEvent.module.css";

export type TalkEventProps = { children: ReactNode; time?: string };

/** What happened, between two messages. */
export function TalkEvent({ children, time }: TalkEventProps) {
  return (
    <div className={styles.event}>
      <span className={styles.text}>
        {children}
        {time && ` · ${time}`}
      </span>
    </div>
  );
}
