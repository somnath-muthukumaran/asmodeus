import { Button } from "../../button/Button.tsx";
import styles from "./NotSaved.module.css";

export type NotSavedProps = { onRetry: () => void; busy?: boolean };

/** Says that a change did not arrive, and offers to send it again. */
export function NotSaved({ onRetry, busy = false }: NotSavedProps) {
  return (
    <span className={styles.line} role="alert">
      Not saved.
      <Button variant="danger" busy={busy} onClick={onRetry}>
        Try again
      </Button>
    </span>
  );
}
