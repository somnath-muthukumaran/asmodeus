import { Button, type ButtonProps } from "@asmodeus/ui";
import { useId } from "react";
import { useSession } from "../lib/session.ts";
import styles from "./parts.module.css";

/**
 * A button that approves something or changes the settings of the team. While
 * that has to wait, it says when it is possible again.
 */
export function ActButton(props: ButtonProps) {
  const { wait } = useSession().connection;
  const id = useId();
  if (!wait) return <Button {...props} />;
  return (
    <span className={styles.act}>
      <Button {...props} disabled aria-describedby={id} />
      <span id={id} className={styles.quiet}>
        {wait}
      </span>
    </span>
  );
}
