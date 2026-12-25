import { useId } from "react";
import { Button } from "../../button/Button.tsx";
import { Menu, type MenuItem } from "../../menu/Menu.tsx";
import styles from "./Answers.module.css";

export type Answer = {
  label: string;
  /** What happens after pressing it, in one line. */
  after: string;
  onPress: () => void;
};

export type AnswersProps = {
  /** The main action. */
  yes?: Answer | undefined;
  no?: Answer | undefined;
  more?: MenuItem[] | undefined;
  moreLabel?: string;
  yesHeading?: string;
  noHeading?: string;
  disabled?: boolean;
  busy?: "yes" | "no" | undefined;
};

export function Answers({
  yes,
  no,
  more,
  moreLabel = "More",
  yesHeading = "If yes",
  noHeading = "If not",
  disabled = false,
  busy,
}: AnswersProps) {
  const id = useId();
  const held = disabled || busy !== undefined;
  const button = (which: "yes" | "no", answer: Answer) => (
    <Button
      variant={which === "yes" ? "main" : "normal"}
      className={styles.button}
      busy={busy === which}
      disabled={disabled || (busy !== undefined && busy !== which)}
      aria-describedby={`${id}-${which}`}
      onClick={answer.onPress}
    >
      {answer.label}
    </Button>
  );
  return (
    <div className={styles.answers}>
      {(yes || no) && (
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
      )}
      <div className={styles.buttons}>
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
    </div>
  );
}
