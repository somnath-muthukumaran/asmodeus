// What can be done with an idea that has started. What a person may not do is
// not shown.
import { type Horizon, type Idea, may, type Ticket } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  IconButton,
  Menu,
  type MenuItem,
  TextArea,
  TextField,
} from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useFirstWork } from "../../../parts/first-work/FirstWork.tsx";
import { Promote, staysOut } from "../../../parts/promote/Promote.tsx";
import { later, useRun } from "../../home/useRun.ts";
import styles from "../../tickets/ticket/Ticket.module.css";
import { horizons } from "../words.ts";
import { isOver } from "./facts.ts";

export type Commands = ReturnType<typeof useCommands>;

/** Each through the outbox, and says what went wrong. */
export function useCommands(idea: Idea, reload: () => void) {
  const { me, done } = useParts();
  const { outbox, connection } = useSession();
  const first = useFirstWork();
  const send = async (path: string, body: object, what: string) => {
    if (connection.wait) done(later);
    await outbox.command(path, { ...body }, `${what} ${idea.number}`);
    reload();
  };
  const tell = (path: string, body: object, what: string, then?: () => void) =>
    send(path, body, what).then(
      () => !connection.wait && then?.(),
      (error) => done(plain(error)),
    );
  const item = { itemKind: "idea", itemId: idea.id };
  const ready = async (then: () => unknown) => {
    if (await first.ready(idea.appId)) await then();
  };
  const resume = () =>
    void ready(() => tell("/commands/continue", item, "Continuing"));
  const reopen = () =>
    void ready(() =>
      tell("/commands/reopen", { ideaId: idea.id }, "Opening", () =>
        done(`${idea.title} is open again.`),
      ),
    );
  const archive = (archived: boolean): void =>
    void tell(
      "/commands/archive",
      { ideaId: idea.id, archived },
      archived ? "Archiving" : "Bringing back",
      () =>
        archived
          ? done(`${idea.title} is archived.`, () => archive(false))
          : done(`${idea.title} is in Ideas again.`),
    );
  return {
    pause: () =>
      void tell("/commands/pause", item, "Pausing", () =>
        done(`Paused ${idea.title}.`, resume),
      ),
    resume,
    reopen,
    archive,
    cancel: async (reason: string) => {
      await send(
        "/commands/cancel",
        { ...item, ...(reason && { reason }) },
        "Cancelling",
      );
      if (connection.wait) return;
      done(
        `Cancelled ${idea.number}.`,
        ...(may(me, "start", "on") ? [reopen] : []),
      );
    },
    dialog: first.dialog,
  };
}

export function Actions({
  idea,
  tickets,
  goals,
  stops,
  commands,
  reload,
}: {
  idea: Idea;
  /** Its own. */
  tickets: Ticket[];
  /** The ones that were used before in this app. */
  goals: string[];
  /** What ends when it is cancelled, in words. */
  stops: string;
  commands: Commands;
  reload: () => void;
}) {
  const { me, done } = useParts();
  const [form, setForm] = useState<"edit" | "cancel" | "promote">();
  const edit = may(me, "ideas", "edit", idea.ownerId);
  const steer = may(me, "running", "edit", idea.ownerId);
  const started = !["draft", "new", "declined"].includes(idea.state);
  const archived = idea.state === "archived";
  const paused = idea.flags.some((flag) => flag.kind === "paused");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `asmodeus://open/ideas/${idea.number}`,
      );
      done(`Copied the app link to ${idea.number}.`);
    } catch {
      done("Could not copy.");
    }
  };

  const items: MenuItem[] = [
    { label: "Copy link", note: "app link", onSelect: () => void copy() },
  ];
  const add = (when: boolean, item: MenuItem) => when && items.push(item);
  add(edit, { label: "Edit title and goal", onSelect: () => setForm("edit") });
  add(idea.state === "done" && staysOut(tickets), {
    label: "Make it a product",
    note: "prototype",
    onSelect: () => setForm("promote"),
  });
  add(
    steer && started && !archived && !isOver(idea),
    paused
      ? { label: "Continue", note: "paused", onSelect: commands.resume }
      : {
          label: "Pause",
          note: "no agent starts anything new",
          onSelect: commands.pause,
        },
  );
  add(
    edit && started && idea.state !== "cancelled",
    archived
      ? {
          label: "Bring it back",
          note: "archived",
          onSelect: () => commands.archive(false),
        }
      : {
          label: "Archive",
          note: "out of the lists, work goes on",
          onSelect: () => commands.archive(true),
        },
  );
  add(idea.state === "cancelled" && may(me, "start", "on"), {
    label: "Reopen idea",
    note: "cancelled",
    onSelect: commands.reopen,
  });
  add(may(me, "cancel", "on") && started && !archived && !isOver(idea), {
    label: "Cancel idea",
    danger: true,
    onSelect: () => setForm("cancel"),
  });

  return (
    <>
      <Menu
        align="end"
        items={items}
        trigger={<IconButton icon="more" label="More actions" />}
      />
      {form === "edit" && (
        <Edit
          idea={idea}
          goals={goals}
          onClose={() => setForm(undefined)}
          reload={reload}
        />
      )}
      {form === "promote" && (
        <Promote
          item={{ ...idea, kind: "idea" }}
          onClose={() => setForm(undefined)}
        />
      )}
      {form === "cancel" && (
        <Cancel
          idea={idea}
          stops={stops}
          onSend={commands.cancel}
          onClose={() => setForm(undefined)}
        />
      )}
    </>
  );
}

function Cancel({
  idea,
  stops,
  onSend,
  onClose,
}: {
  idea: Idea;
  stops: string;
  onSend: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const { me } = useParts();
  const { busy, refused, run } = useRun();
  const [reason, setReason] = useState("");
  const back = may(me, "start", "on")
    ? "and you can reopen it"
    : "and it can be reopened";
  return (
    <FormDialog
      title={`Cancel ${idea.number}?`}
      description={`${stops}. The requirements, screens and decisions are kept, ${back}.`}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              await onSend(reason.trim());
              onClose();
            });
          }}
        >
          <TextArea
            label="Why, for the people who work on it (optional)"
            maxLength={1000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            {...(refused && { error: refused })}
          />
          <span className={styles.line}>
            <Button type="submit" variant="danger" busy={busy}>
              Cancel the idea
            </Button>
            <Button onClick={close}>Keep it</Button>
          </span>
        </form>
      )}
    </FormDialog>
  );
}

function Edit({
  idea,
  goals,
  onClose,
  reload,
}: {
  idea: Idea;
  goals: string[];
  onClose: () => void;
  reload: () => void;
}) {
  const { done } = useParts();
  const { outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const before = {
    title: idea.title,
    goal: idea.goal ?? "",
    horizon: idea.horizon ?? "later",
  };
  const [now, setNow] = useState(before);
  const [wrong, setWrong] = useState<string>();
  const changed =
    now.title !== before.title ||
    now.goal !== before.goal ||
    now.horizon !== before.horizon;

  const save = () => {
    const title = now.title.trim();
    if (!title) return setWrong("Write a title.");
    if (!changed) return onClose();
    const send = () =>
      outbox.change(
        `/ideas/${idea.id}`,
        {
          revision: idea.revision,
          title,
          goal: now.goal.trim(),
          horizon: now.horizon as Horizon,
        },
        `The change of ${idea.number}`,
      );
    if (connection.wait) {
      send().catch((error) => done(plain(error)));
      done(later);
      return onClose();
    }
    run(async () => {
      await send();
      reload();
      onClose();
    });
  };

  return (
    <FormDialog
      title={`Edit ${idea.number}`}
      description="Everyone sees the new title at once."
      lost={changed ? "The change is not saved." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <TextField
            label="Title"
            value={now.title}
            onChange={(event) => {
              setWrong(undefined);
              setNow({ ...now, title: event.target.value });
            }}
            {...(wrong && { error: wrong })}
          />
          <TextField
            label="Goal"
            value={now.goal}
            onChange={(event) => setNow({ ...now, goal: event.target.value })}
          />
          {goals.length > 0 && (
            <span className={styles.line}>
              {goals.map((goal) => (
                <Button
                  key={goal}
                  aria-label={`Goal: ${goal}`}
                  aria-pressed={now.goal === goal}
                  onClick={() => setNow({ ...now, goal })}
                >
                  {goal}
                </Button>
              ))}
            </span>
          )}
          <Choice
            label="When"
            options={horizons.map((one) => ({
              value: one.id,
              label: one.title,
            }))}
            value={now.horizon}
            onValueChange={(horizon) =>
              setNow({ ...now, horizon: horizon as Horizon })
            }
          />
          {refused && <p role="alert">{refused}</p>}
          <span className={styles.line}>
            <Button type="submit" variant="main" busy={busy}>
              Save
            </Button>
            <Button onClick={close}>Cancel</Button>
          </span>
        </form>
      )}
    </FormDialog>
  );
}
