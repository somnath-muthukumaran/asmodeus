import { Icon } from "@asmodeus/ui";
import type { Stage } from "./facts.ts";
import styles from "./Idea.module.css";

/** How far a stage is, as a small round mark. The words say it too. */
export function Mark({ state }: { state: Stage["state"] }) {
  return (
    <span
      className={`${styles.mark} ${styles[state] ?? ""}`}
      aria-hidden="true"
    >
      {state === "done" && <Icon name="approve" className={styles.tick} />}
    </span>
  );
}
