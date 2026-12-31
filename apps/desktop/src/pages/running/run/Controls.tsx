// The buttons of a run, and the line about where it was paused.
import {
  type AllPaused,
  type CommandAnswer,
  type Flag,
  type Idea,
  may,
  type RunRow,
  type Task,
  type Ticket,
} from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { TakeOver } from "../../../parts/takeover/TakeOver.tsx";
import { useRun } from "../../home/useRun.ts";
import { type Buttons, buttonsFor, type Facts } from "./buttons.ts";
import { HandOff } from "./HandOff.tsx";
import styles from "./RunPanel.module.css";

type Item = {
  itemKind: "idea" | "ticket" | "task";
  itemId: string | undefined;
};

const paused = (item: { flags: Flag[] } | undefined) =>
  !!item?.flags.some((flag) => flag.kind === "paused");

export function Controls({
  run,
  name,
  checkpoint,
  allPaused,
  far,
  reload,
}: {
  run: RunRow;
  name: string;
  /** The number of the last one. */
  checkpoint: number | undefined;
  allPaused: AllPaused | undefined;
  /** Whose computer has it, when it is not the own one. */
  far: string | undefined;
  reload: () => void;
}) {
  const { me, ask, done } = useParts();
  const { outbox } = useSession();
  const { busy, refused, run: once } = useRun();
  const ofTicket = run.itemKind === "ticket";
  const tasks = useLoaded<Task[]>(`/tasks?ticketId=${run.itemId}`, [
    "task",
    "ticket",
  ]);
  const tickets = useLoaded<Ticket[]>("/tickets", ["ticket"]);
  const ideas = useLoaded<Idea[]>("/ideas", ["idea"]);

  const task = tasks.data?.find((one) => one.id === run.taskId);
  const ticket = ofTicket
    ? tickets.data?.find((one) => one.id === run.itemId)
    : undefined;
  const ideaId = ofTicket ? ticket?.ideaId : run.itemId;
  const idea = ideas.data?.find((one) => one.id === ideaId);
  const known =
    (!ofTicket || !!ticket) &&
    (!ideaId || !ideas.loading) &&
    (!run.taskId || !!task);
  const taskState: Facts["task"] = !run.taskId
    ? "none"
    : task &&
      (task.state === "done" || task.state === "stopped" ? task.state : "open");
  const pausedAt: Facts["pausedAt"] = allPaused
    ? "all"
    : !known
      ? undefined
      : paused(idea) && ofTicket
        ? "idea"
        : paused(ticket) && run.taskId
          ? "ticket"
          : "own";

  const buttons = buttonsFor(
    {
      state: run.state,
      task: taskState,
      pausedAt,
      withMe: run.byHand?.personId === me.person.id,
    },
    {
      steer: run.maySteer,
      takeOver: run.mayTakeOver,
      handOff: run.mayHandOff,
      cancel: may(me, "cancel", "on"),
      pauseAll: may(me, "pause", "on"),
      steerIdea: !!idea && may(me, "running", "edit", idea.ownerId),
    },
  );

  const own: Item =
    run.taskId && taskState !== "done"
      ? { itemKind: "task", itemId: run.taskId }
      : { itemKind: run.itemKind, itemId: run.itemId };
  const send = async (
    path: string,
    body: Record<string, unknown>,
    what: string,
  ) => {
    await outbox.command<CommandAnswer>(path, body, what);
    reload();
  };
  const goOn = (item: Item) =>
    send("/commands/continue", item, `Continuing ${name}`);
  const from = checkpoint ? ` from checkpoint ${checkpoint}` : "";
  const press = (main: NonNullable<Buttons["main"]>) =>
    once(async () => {
      if (main === "pause") {
        await send("/commands/pause", own, `Pausing ${name}`);
        done(
          `Pausing ${name}. The step in progress starts again when you continue.`,
          () => goOn(own),
        );
        return;
      }
      if (main === "continue_all") {
        await send("/commands/continue-all", {}, "Continuing all agents");
        done("All agents go on from their last checkpoint.");
        return;
      }
      if (main === "continue_ticket") {
        await goOn({ itemKind: "ticket", itemId: run.itemId });
      } else if (main === "continue_idea") {
        await goOn({ itemKind: "idea", itemId: ideaId as string });
      } else await goOn(own);
      done(
        `${main === "start_again" ? "Started again" : "Continued"}${from || " where it was"}.`,
      );
    });

  const stop = () =>
    ask({
      title: `Stop ${name}?`,
      text: `The agent and every command it started end now. Files and checkpoints are kept, so it can start again later.${
        far
          ? ` It runs on ${far}'s computer, and the app there carries it out.`
          : ""
      }`,
      confirmLabel: "Stop the run",
      danger: true,
      run: async () => {
        await send(
          "/commands/cancel",
          { itemKind: "task", itemId: run.taskId },
          `Stopping ${name}`,
        );
        done(`Stopping ${name}. Files and checkpoints are kept.`);
      },
    });

  const words = {
    pause: "Pause",
    continue: "Continue",
    continue_ticket: "Continue the ticket",
    continue_idea: "Continue the idea",
    continue_all: "Continue all",
    start_again: "Start again",
  };
  const above =
    run.state !== "paused"
      ? undefined
      : pausedAt === "ticket"
        ? "The whole ticket is paused."
        : pausedAt === "idea"
          ? "The idea above this ticket is paused."
          : undefined;
  const { main } = buttons;

  return (
    <>
      <div className={styles.buttons}>
        {main && (
          <Button
            variant={main === "pause" ? "normal" : "main"}
            busy={busy}
            onClick={() => press(main)}
          >
            {words[main]}
          </Button>
        )}
        {buttons.handOff && (
          <HandOff
            run={run}
            name={name}
            checkpoint={checkpoint}
            reload={reload}
          />
        )}
        {/* After a hand back it can still wait, and says for what. */}
        {(buttons.takeOver ||
          buttons.handBack ||
          (run.byHand?.personId === me.person.id &&
            run.byHand.state === "waits_for_yes")) && (
          <TakeOver run={run} name={name} />
        )}
        {buttons.stop && (
          <Button variant="danger" onClick={stop}>
            Stop
          </Button>
        )}
      </div>
      {above && <p className={styles.quiet}>{above}</p>}
      {refused && (
        <p role="alert" className={styles.bad}>
          {refused}
        </p>
      )}
    </>
  );
}
