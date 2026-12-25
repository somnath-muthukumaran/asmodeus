import { useEffect, useRef } from "react";
import { Button } from "../../button/Button.tsx";
import styles from "./LoadMore.module.css";

export type LoadMoreProps = {
  shown: number;
  total: number;
  onLoadMore: () => void;
  busy?: boolean;
  /** What went wrong the last time. */
  error?: string;
  label?: string;
  busyLabel?: string;
  retryLabel?: string;
  /** How many of how many are shown, in words. */
  countText?: string;
};

export function LoadMore({
  shown,
  total,
  onLoadMore,
  busy = false,
  error,
  label = "Load more",
  busyLabel = "Loading",
  retryLabel = "Try again",
  countText = `${shown} of ${total} shown`,
}: LoadMoreProps) {
  const count = useRef<HTMLSpanElement>(null);
  const held = useRef(false);
  const more = shown < total;
  // With the last entry the button goes; the focus must not go with it.
  useEffect(() => {
    if (!more && held.current) count.current?.focus();
    if (!more) held.current = false;
  }, [more]);

  return (
    <div className={styles.more}>
      {more && (
        <Button
          busy={busy}
          onClick={onLoadMore}
          onFocus={() => {
            held.current = true;
          }}
          onBlur={(event) => {
            // A button that is taken away sends no other place.
            if (event.relatedTarget) held.current = false;
          }}
        >
          {busy ? busyLabel : error ? retryLabel : label}
        </Button>
      )}
      <span ref={count} tabIndex={-1} className={styles.count} role="status">
        {countText}
      </span>
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
