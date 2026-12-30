import { type ReactNode, useId } from "react";
import { Button } from "../../button/Button.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { LinkButton } from "../../link/Link.tsx";
import { ViewSwitch } from "../../view-switch/ViewSwitch.tsx";
import { Written } from "../read/Written.tsx";
import { useAnswered } from "../work/useAnswered.ts";
import styles from "./WishCard.module.css";

export type WishChoice = {
  label: string;
  /** What happens after pressing it. */
  after: string;
  onPress: () => void;
};

export type WishCardProps = {
  kind: string;
  title: string;
  /** What was understood. */
  text: string;
  /** Left out when there is nothing to say about money. */
  price?: string;
  priceLine?: string;
  howFar?: {
    label?: string;
    options: { value: string; label: string }[];
    value: string;
    onValueChange: (value: string) => void;
  };
  /** Left out when there is nothing to say yes to yet. */
  yes?: WishChoice | undefined;
  /** Other ways to read the wish. */
  others?: WishChoice[];
  /** Small ones that need no words of their own. */
  more?: Omit<WishChoice, "after">[];
  state?: "open" | "busy" | "started" | "thrown";
  /** Says what happened, once it is started or thrown away. */
  stateText?: string;
  startedWord?: string;
  thrownWord?: string;
  action?: { label: string; onPress: () => void };
  /** Said while busy, when this card does not know which choice it is. */
  workingWord?: string;
};

export function WishCard({
  kind,
  title,
  text,
  price,
  priceLine,
  howFar,
  yes,
  others = [],
  more = [],
  state = "open",
  stateText,
  startedWord = "Started",
  thrownWord = "Thrown away",
  action,
  workingWord = "Working",
}: WishCardProps) {
  const id = useId();
  const open = state === "open" || state === "busy";
  const { pressed, setPressed, status } = useAnswered(open);
  const busy = state === "busy" ? pressed : undefined;
  // Busy with a choice that was not made here: nothing can be pressed.
  const unknown = state === "busy" && busy === undefined;

  const choice = (given: WishChoice, which: number) => (
    <div key={given.label} className={styles.choice}>
      <span id={`${id}-${which}`} className={styles.after}>
        {given.after}
      </span>
      <Button
        variant={given === yes ? "main" : "normal"}
        className={styles.button}
        aria-describedby={`${id}-${which}`}
        busy={busy === String(which)}
        disabled={state === "busy" && busy !== String(which)}
        onClick={() => {
          setPressed(String(which));
          given.onPress();
        }}
      >
        {given.label}
      </Button>
    </div>
  );

  let body: ReactNode = null;
  if (open) {
    body = (
      <>
        {howFar && (
          <div className={styles.far}>
            <span className={styles.line}>{howFar.label ?? "How far?"}</span>
            <div className={styles.options}>
              <ViewSwitch
                label={howFar.label ?? "How far?"}
                options={howFar.options}
                value={howFar.value}
                onValueChange={howFar.onValueChange}
                disabled={state === "busy"}
              />
            </div>
          </div>
        )}
        <div className={styles.choices}>
          {[...(yes ? [yes] : []), ...others].map(choice)}
        </div>
        {more.length > 0 && (
          <div className={styles.more}>
            {more.map((one) => (
              <LinkButton
                key={one.label}
                disabled={state === "busy"}
                onClick={() => {
                  setPressed(one.label);
                  one.onPress();
                }}
              >
                {one.label}
              </LinkButton>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <article
      className={cx(styles.card, open && styles.waiting)}
      aria-labelledby={id}
      aria-busy={state === "busy" || undefined}
    >
      <span className={cx(styles.kind, open && styles.yours)}>{kind}</span>
      <h3 id={id} className={styles.title}>
        <Written inline text={title} />
      </h3>
      <p className={styles.text}>
        <Written inline text={text} />
      </p>
      {(price || priceLine) && (
        <p className={styles.price}>
          {price && <strong className={styles.amount}>{price}</strong>}
          {priceLine && <span className={styles.line}>{priceLine}</span>}
        </p>
      )}
      <div
        ref={status}
        role="status"
        tabIndex={-1}
        className={
          unknown ? styles.working : open ? styles.quiet : styles.state
        }
      >
        {unknown && (
          <>
            <Spinner />
            {workingWord}
          </>
        )}
        {!open && (
          <>
            <strong>{state === "thrown" ? thrownWord : startedWord}</strong>
            {stateText && <span>{stateText}</span>}
            {action && <Button onClick={action.onPress}>{action.label}</Button>}
          </>
        )}
      </div>
      {body}
    </article>
  );
}

/** Several wishes: beside each other when there is room, else below. */
export function WishCards({ children }: { children: ReactNode }) {
  return <div className={styles.cards}>{children}</div>;
}
