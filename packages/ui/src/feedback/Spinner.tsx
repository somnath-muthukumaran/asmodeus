import styles from "./Spinner.module.css";

/** Only for the eye. The text beside it says what is going on. */
export function Spinner() {
  return <span className={styles.spinner} aria-hidden="true" />;
}
