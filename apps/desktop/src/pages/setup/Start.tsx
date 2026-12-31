// What a person starts with: code that exists, or something new.
import { may } from "@asmodeus/contracts";
import { Button, PageState } from "@asmodeus/ui";
import { whoCan } from "../../app/words.ts";
import { useParts } from "../../parts/context.ts";
import styles from "./Setup.module.css";

const ways = [
  {
    key: "code",
    name: "We already have software",
    about:
      "Agents read your code first. They change nothing until you ask for something.",
    steps: [
      "Choose the folder of your code, or paste its web address",
      "Agents read the code and draw a map of what exists",
      "You answer three questions and save the map",
    ],
  },
  {
    key: "new",
    name: "We are starting something new",
    about:
      "Say what you want to build. Asmodeus proposes how to build it, and what it costs.",
    steps: [
      "Describe the product in a sentence or two",
      "Answer two questions at most",
      "Say yes to the plan, and the work on the first idea starts",
    ],
  },
];

export function Start({
  step,
  onCode,
  onNew,
  onPeople,
}: {
  step: number;
  onCode: () => void;
  onNew: () => void;
  onPeople: () => void;
}) {
  const { me } = useParts();
  const mayAdd = may(me, "apps", "on");
  return (
    <>
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          {step === 2 ? "How do you want to start?" : "Your code or your idea"}
        </h1>
        <p className={styles.text}>You can add more apps later.</p>
      </div>
      {mayAdd ? (
        <div className={styles.ways}>
          {ways.map(({ key, name, about, steps }) => (
            <section key={key} className={styles.card} aria-label={name}>
              <p className={styles.text}>{about}</p>
              <ol className={styles.list}>
                {steps.map((one) => (
                  <li key={one}>{one}</li>
                ))}
              </ol>
              <div>
                <Button
                  variant="main"
                  onClick={key === "code" ? onCode : onNew}
                >
                  {name}
                </Button>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <PageState
          kind="view_only"
          text={`${whoCan(me.access, "apps", "on")} can create apps.`}
        />
      )}
      <div className={styles.buttons}>
        <Button variant="quiet" onClick={onPeople}>
          Skip for now
        </Button>
      </div>
    </>
  );
}
