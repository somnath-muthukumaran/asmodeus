import { Button, Icon } from "@asmodeus/ui";
import { useParts } from "../../parts/context.ts";
import styles from "./Home.module.css";

/** The way to the page before, when there is one. */
export function BackButton() {
  const { back } = useParts();
  if (!back) return null;
  return (
    <Button
      className={styles.back}
      title={back.title}
      aria-label={back.title}
      onClick={back.onClick}
    >
      <Icon name="chevron" className={styles.left ?? ""} />
      {back.label}
    </Button>
  );
}
