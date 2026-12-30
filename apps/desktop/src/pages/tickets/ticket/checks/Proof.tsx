// What shows that a check holds: the newest proof, and the older ones below it.
import type { CheckProof, CheckWithProof } from "@asmodeus/contracts";
import { visible } from "@asmodeus/ui";
import { Time } from "../../../../parts/time.tsx";
import styles from "./Checks.module.css";
import { Picture } from "./Picture.tsx";
import { outcomeWords, type Shown } from "./words.ts";

const nothing: Record<Shown, string> = {
  not_written: "No test is written yet.",
  written: "The test is written. It has not run on this code.",
  running: "The tests run now.",
  failing: "There is no proof to show.",
  passed: "There is no proof to show.",
  passed_by_hand: "There is no proof to show.",
};

export function Proof({
  one,
  state,
  ticketId,
  technical,
  plain,
  nameOf,
}: {
  one: CheckWithProof;
  state: Shown;
  ticketId: string;
  technical: boolean;
  /** Takes files and code out of what tests and agents wrote. */
  plain: (text: string) => string;
  nameOf: (personId: string | undefined) => string;
}) {
  const [newest, ...older] = one.proof;
  const who = (proof: CheckProof) => {
    if (proof.from === "tests") return "The tests";
    if (proof.from === "agent") return "An agent";
    return `${nameOf(proof.personId)}, by hand`;
  };
  const show = (proof: CheckProof, at: number) => (
    <div key={at} className={styles.proof}>
      <p className={styles.line}>
        <strong>{outcomeWords[proof.outcome]}</strong>
        <span className={styles.quiet}>
          {who(proof)} · <Time at={proof.at} />
        </span>
      </p>
      {proof.note && (
        // What a person wrote are their own words.
        <p className={styles.note}>
          {technical || proof.from === "person"
            ? visible(proof.note)
            : plain(proof.note)}
        </p>
      )}
      {technical && proof.log && (
        <pre
          className={styles.log}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls with the keyboard
          tabIndex={0}
        >
          {visible(proof.log)}
        </pre>
      )}
      {proof.pictures.map((picture, i) => (
        <Picture
          key={picture.id}
          ticketId={ticketId}
          picture={picture}
          name={
            technical ? picture.name : `Picture ${i + 1} of ${one.check.number}`
          }
        />
      ))}
    </div>
  );
  return (
    <>
      {state === "running" && <p className={styles.note}>{nothing.running}</p>}
      {newest
        ? show(newest, 0)
        : state !== "running" && (
            <p className={styles.note}>{nothing[state]}</p>
          )}
      {older.length > 0 && (
        <>
          <h4 className={styles.earlier}>Earlier</h4>
          {older.map((proof, at) => show(proof, at + 1))}
        </>
      )}
    </>
  );
}
