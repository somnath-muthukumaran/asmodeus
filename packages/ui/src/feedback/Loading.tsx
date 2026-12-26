import styles from "./Loading.module.css";
import { Spinner } from "./Spinner.tsx";

/** Says that something is on its way, also to a screen reader. */
export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <div className={styles.loading} role="status">
      <Spinner />
      {text}
    </div>
  );
}
