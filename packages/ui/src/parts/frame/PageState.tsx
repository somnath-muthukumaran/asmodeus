import type { ReactNode } from "react";
import { Flag } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import { EmptyState } from "../../feedback/EmptyState.tsx";
import { Loading } from "../../feedback/Loading.tsx";
import styles from "./PageState.module.css";

export type PageStateKind =
  "loading" | "empty" | "no_match" | "error" | "view_only" | "offline";

export type PageStateProps = {
  /** Left out when the page is as it should be. */
  kind?: PageStateKind | undefined;
  title?: string;
  text?: string;
  action?: ReactNode;
  /** The content of the page. View only and offline stand above it, the others replace it. */
  children?: ReactNode;
};

const titles: Record<PageStateKind, string> = {
  loading: "Loading…",
  empty: "Nothing here yet",
  no_match: "Nothing matches",
  error: "This did not load",
  view_only: "View only",
  offline: "No connection",
};

export function PageState({
  kind,
  title,
  text,
  action,
  children,
}: PageStateProps) {
  if (!kind) return children;
  const word = title ?? titles[kind];
  if (kind === "view_only" || kind === "offline") {
    return (
      <>
        <div
          className={cx(styles.line, kind === "offline" && styles.offline)}
          role={kind === "offline" ? "status" : undefined}
        >
          <Flag tone={kind === "offline" ? "warn" : "neutral"} word={word} />
          {text && <span className={styles.text}>{text}</span>}
          {action}
        </div>
        {children}
      </>
    );
  }
  if (kind === "loading") {
    return (
      <div className={styles.loading}>
        <Loading text={word} />
        {text && <p className={styles.text}>{text}</p>}
      </div>
    );
  }
  return (
    <div className={styles.state}>
      <EmptyState
        title={word}
        {...(text && { text })}
        action={action}
        {...(kind === "error" && { role: "alert" as const })}
        {...(kind === "no_match" && { role: "status" as const })}
      />
    </div>
  );
}
