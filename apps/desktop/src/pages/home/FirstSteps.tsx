import styles from "./Home.module.css";

/** What a person without chats reads here. */
export function FirstSteps() {
  return (
    <p className={styles.quiet}>
      No chats yet. Write something above to start one.
    </p>
  );
}
