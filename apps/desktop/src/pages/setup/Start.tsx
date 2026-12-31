// What a person starts with. So far that is code that exists.
import { may } from "@asmodeus/contracts";
import { Button, PageState } from "@asmodeus/ui";
import { whoCan } from "../../app/words.ts";
import { useParts } from "../../parts/context.ts";
import styles from "./Setup.module.css";

export function Start({
  step,
  onCode,
  onDone,
}: {
  step: number;
  onCode: () => void;
  onDone: () => void;
}) {
  const { me } = useParts();
  const mayAdd = may(me, "apps", "on");
  return (
    <>
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          {step === 2 ? "How do you want to start?" : "Your code"}
        </h1>
        <p className={styles.text}>You can add more apps later.</p>
      </div>
      {mayAdd ? (
        <div className={styles.group}>
          <p className={styles.text}>
            Agents read your code first. They change nothing until you ask for
            something.
          </p>
          <ol className={styles.text}>
            <li>Choose the folder of your code, or paste its web address.</li>
            <li>Agents read the code and draw a map of what exists.</li>
            <li>You answer three questions and save the map.</li>
          </ol>
          <div className={styles.buttons}>
            <Button variant="main" onClick={onCode}>
              We already have software
            </Button>
          </div>
        </div>
      ) : (
        <PageState
          kind="view_only"
          text={`${whoCan(me.access, "apps", "on")} can create apps.`}
        />
      )}
      <div className={styles.buttons}>
        <Button variant="quiet" onClick={onDone}>
          Go to Home
        </Button>
      </div>
    </>
  );
}
