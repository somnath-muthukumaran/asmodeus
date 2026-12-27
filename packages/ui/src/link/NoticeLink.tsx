import type { ReactNode } from "react";
import { Icon } from "../icon/Icon.tsx";
import styles from "./NoticeLink.module.css";

export type NoticeLinkProps = { children: ReactNode; onPress: () => void };

/** A line that waits for the person and leads to where it is done. */
export function NoticeLink({ children, onPress }: NoticeLinkProps) {
  return (
    <button type="button" className={styles.notice} onClick={onPress}>
      <span className={styles.dot} aria-hidden="true" />
      {children}
      <span className={styles.arrow}>
        <Icon name="chevron" />
      </span>
    </button>
  );
}
