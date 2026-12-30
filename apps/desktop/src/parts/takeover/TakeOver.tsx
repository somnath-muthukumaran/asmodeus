// The button of a run for its folder: “Take over” for who may, “Hand back” for
// who has it. Nothing for everybody else.
import type { CommandAnswer, RunRow } from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../lib/session.ts";
import { useRun } from "../../pages/home/useRun.ts";
import { useParts } from "../context.ts";
import { HandBackDialog } from "./HandBackDialog.tsx";
import styles from "./TakeOver.module.css";
import { TakeOverDialog } from "./TakeOverDialog.tsx";
import { places } from "./words.ts";

export function TakeOver({ run, name }: { run: RunRow; name: string }) {
  const { me, done } = useParts();
  const { outbox } = useSession();
  const [asking, setAsking] = useState(false);
  const { busy, refused, run: once } = useRun();
  const hand = run.byHand;
  const over = run.state === "finished" || run.state === "stopped";
  const close = () => setAsking(false);

  if (!hand) {
    if (!run.mayTakeOver || over) return null;
    return (
      <>
        <Button onClick={() => setAsking(true)}>Take over</Button>
        {asking && <TakeOverDialog run={run} name={name} onClose={close} />}
      </>
    );
  }
  if (hand.personId !== me.person.id || over) return null;
  const problem = (refused ?? hand.problem) && (
    <p role="alert" className={styles.bad}>
      {refused ?? hand.problem}
    </p>
  );
  if (hand.state === "stopping") {
    return (
      <>
        <Button busy>Finishing its step</Button>
        {problem}
      </>
    );
  }
  if (hand.state === "handing_back")
    return <Button busy>Saving your changes</Button>;
  if (hand.state === "waits_for_yes") {
    return (
      <p className={styles.quiet}>
        Handed back. It goes on after a yes to the protected file.
      </p>
    );
  }
  if (hand.state !== "open") return null;
  const again = () =>
    once(async () => {
      await outbox.command<CommandAnswer>(
        "/commands/take-over",
        { jobId: run.jobId, where: hand.where },
        `Opening ${name}`,
      );
      done(`It opens again in ${places[hand.where]}.`);
    });
  return (
    <>
      <Button variant="main" onClick={() => setAsking(true)}>
        Hand back
      </Button>
      <Button busy={busy} onClick={again}>
        Open again
      </Button>
      {problem}
      {asking && <HandBackDialog run={run} name={name} onClose={close} />}
    </>
  );
}
