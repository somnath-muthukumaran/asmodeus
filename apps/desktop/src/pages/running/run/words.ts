import type { RunDetail, RunRow } from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";
import { runState } from "../../tickets/ticket/words.ts";

const tones: Record<RunRow["state"], Tone> = {
  waiting_to_start: "neutral",
  working: "good",
  stuck: "bad",
  waiting: "warn",
  paused: "warn",
  interrupted: "warn",
  stopped: "neutral",
  with_person: "you",
  finished: "good",
};

export function badge(run: RunRow, me: string): { tone: Tone; word: string } {
  const mine = run.byHand?.personId === me;
  const word =
    mine && run.state === "with_person"
      ? "With you"
      : mine && run.state === "finished" && run.byHand?.state === "finished"
        ? "Finished by you"
        : runState(run.state);
  return { tone: tones[run.state], word };
}

/** The files of all checkpoints and of a person, each counted once. */
export function changedFiles({ checkpoints, run }: RunDetail) {
  const paths = checkpoints.flatMap((one) =>
    one.files.map((file) => `${one.repositoryId}/${file.path}`),
  );
  for (const file of run.byHand?.files ?? []) {
    paths.push(`${run.repositoryId}/${file.path}`);
  }
  return new Set(paths).size;
}

export function checkpointLine({ checkpoints, run }: RunDetail) {
  const last = checkpoints.at(-1);
  if (!last) return "No checkpoint yet.";
  const after =
    run.state === "working"
      ? "working on the next"
      : run.state === "finished" || run.state === "stopped"
        ? undefined
        : "it goes on from here";
  return [`Checkpoint ${last.number}`, after].filter(Boolean).join(" · ");
}
