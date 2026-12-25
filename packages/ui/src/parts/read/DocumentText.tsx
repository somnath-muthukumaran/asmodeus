import type { ReactNode } from "react";
import styles from "./DocumentText.module.css";

export type DocumentTextProps = {
  /** The written document: headings, paragraphs, lists, tables and so on. */
  children?: ReactNode;
};

export function DocumentText({ children }: DocumentTextProps) {
  return <div className={styles.document}>{children}</div>;
}
