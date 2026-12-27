import type { Feature } from "@asmodeus/contracts";
import { Button, PageState } from "@asmodeus/ui";
import type { ReactNode } from "react";
import { whoCan } from "../app/words.ts";
import { useParts } from "./context.ts";
import styles from "./parts.module.css";

export type ListStateProps = {
  /** While the first answer, or a new one for an empty list, is on its way. */
  loading?: boolean;
  /** What went wrong, as a sentence. */
  error?: string | undefined;
  onRetry?: (() => void) | undefined;
  /** How many there are. Left out until it is known. */
  total?: number | undefined;
  /** How many the search and the filters leave. */
  shown?: number | undefined;
  empty: { title: string; text?: string; action?: ReactNode };
  search?: string;
  /** Takes the search and all filters away. */
  onClear?: () => void;
  /** Set when the person may only look: the feature that says who may more. */
  viewOnly?: Feature | undefined;
  offline?: boolean;
  /** The list. */
  children: ReactNode;
};

/** Everything a list can be besides full. */
export function ListState({
  loading,
  error,
  onRetry,
  total,
  shown = total,
  empty,
  search,
  onClear,
  viewOnly,
  offline,
  children,
}: ListStateProps) {
  const { me } = useParts();
  const retry = onRetry && <Button onClick={onRetry}>Try again</Button>;
  // What was loaded before stays in sight.
  const loaded = total !== undefined && !(loading && total === 0);

  let body: ReactNode;
  if (!loaded) {
    body =
      error && !loading ? (
        <PageState kind="error" text={error} action={retry} />
      ) : (
        <PageState kind="loading" />
      );
  } else if (total === 0) {
    const { title, text, action } = empty;
    body = (
      <PageState
        kind="empty"
        title={title}
        {...(text && { text })}
        action={action}
      />
    );
  } else if (shown === 0) {
    body = (
      <PageState
        kind="no_match"
        {...(search && { title: `Nothing matches “${search}”` })}
        action={
          onClear && <Button onClick={onClear}>Clear search and filters</Button>
        }
      />
    );
  } else {
    body = children;
  }
  if (body !== children) body = <div className={styles.state}>{body}</div>;
  // The old data is still there, but the newest did not come.
  if (loaded && error && !offline) {
    body = (
      <PageState
        kind="view_only"
        title="Not up to date"
        text={error}
        action={retry}
      >
        {body}
      </PageState>
    );
  }
  if (viewOnly && !me.alone) {
    body = (
      <PageState
        kind="view_only"
        text={`${whoCan(me.access, viewOnly, "edit")} can change this.`}
      >
        {body}
      </PageState>
    );
  }
  if (offline) {
    body = (
      <PageState kind="offline" text="You see what was loaded last.">
        {body}
      </PageState>
    );
  }
  return body;
}
