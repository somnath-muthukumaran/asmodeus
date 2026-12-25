import styles from "./KeyLine.module.css";

export type KeyLineProps = {
  keys: { key: string; does: string }[];
};

export function KeyLine({ keys }: KeyLineProps) {
  return (
    <ul className={styles.line}>
      {keys.map(({ key, does }) => (
        <li key={key} className={styles.entry}>
          <kbd className={styles.key}>{key}</kbd>
          {does}
        </li>
      ))}
    </ul>
  );
}
