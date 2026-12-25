import styles from "./Loading.module.css";
import { Spinner } from "./Spinner.tsx";

export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <div className={styles.loading} role="status">
      <Spinner />
      {text}
    </div>
  );
}
