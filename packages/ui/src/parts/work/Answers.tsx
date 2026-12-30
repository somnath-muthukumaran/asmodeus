import { type ReactNode, useId } from "react";
import { Button } from "../../button/Button.tsx";
import { Menu, type MenuItem } from "../../menu/Menu.tsx";
import styles from "./Answers.module.css";

export type Answer = {
  label: string;
  /** What happens after pressing it, in one line. */
  after: string;
  onPress: () => void;
  /** Not yet. The button has its place, so that the others stay. */
  disabled?: boolean | undefined;
};

export type AnswersProps = {
  /** To look at before the answer. It is then the main action. */
  first?: { label: string; onPress: () => void } | undefined;
  /** The main action. */
  yes?: Answer | undefined;
  no?: Answer | undefined;
  more?: MenuItem[] | undefined;
  moreLabel?: string;
  yesHeading?: string;
  noHeading?: string;
  disabled?: boolean;
  busy?: "yes" | "no" | undefined;
  /** Puts what happens and the buttons in two places. */
  apart?: (lines: ReactNode, buttons: ReactNode) => ReactNode;
};

export function Answers({
  first,
  yes,
  no,
  more,
  moreLabel = "More",
  yesHeading = "If yes",
  noHeading = "If not",
  disabled = false,
  busy,
  apart,
}: AnswersProps) {
  const id = useId();
  const held = disabled || busy !== undefined;
  const button = (which: "yes" | "no", answer: Answer) => (
    <Button
      variant={which === "yes" && !first ? "main" : "normal"}
      className={styles.button}
      busy={busy === which}
      disabled={
        disabled || answer.disabled || (busy !== undefined && busy !== which)
      }
      aria-describedby={`${id}-${which}`}
      onClick={answer.onPress}
    >
      {answer.label}
    </Button>
  );
  const lines = (yes || no) && (
    <dl className={styles.after}>
      {yes && (
        <div>
          <dt className={styles.heading}>{yesHeading}</dt>
          <dd id={`${id}-yes`} className={styles.line}>
            {yes.after}
          </dd>
        </div>
      )}
      {no && (
        <div>
          <dt className={styles.heading}>{noHeading}</dt>
          <dd id={`${id}-no`} className={styles.line}>
            {no.after}
          </dd>
        </div>
      )}
    </dl>
  );
  const buttons = (
    <div className={styles.buttons}>
      {first && (
        <Button
          variant="main"
          className={styles.button}
          disabled={held}
          onClick={first.onPress}
        >
          {first.label}
        </Button>
      )}
      {yes && button("yes", yes)}
      {no && button("no", no)}
      {more &&
        more.length > 0 &&
        // Without its menu, so that no press can open one.
        (held ? (
          <Button variant="quiet" disabled>
            {moreLabel}
          </Button>
        ) : (
          <Menu
            items={more}
            trigger={<Button variant="quiet">{moreLabel}</Button>}
          />
        ))}
    </div>
  );
  if (apart) return apart(lines, buttons);
  return (
    <div className={styles.answers}>
      {lines}
      {buttons}
    </div>
  );
}
