// What can be done with a ticket. What a person may not do is not shown.
import {
  type AppShort,
  decisionDefaults,
  may,
  type PersonShort,
  type Release,
  type Ticket,
} from "@asmodeus/contracts";
import {
  Button,
  Choice,
  IconButton,
  Menu,
  type MenuItem,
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
import { mayTakeBack, TakeBack } from "../../releases/TakeBack.tsx";
import { isOver, isPaused } from "./facts.ts";
import styles from "./Ticket.module.css";

export type Commands = ReturnType<typeof useCommands>;

/** Pause, continue and cancel, each through the outbox. */
export function useCommands(ticket: Ticket, reload: () => void) {
  const { outbox, connection } = useSession();
  const { done } = useParts();
  const first = useFirstWork();
  const send = async (command: string, what: string) => {
    await outbox.command(
      `/commands/${command}`,
      { itemKind: "ticket", itemId: ticket.id },
      what,
    );
    reload();
  };
  const tell = (command: string, what: string) => {
    if (connection.wait) done(later);
    send(command, what).catch((error) => done(plain(error)));
  };
  return {
    pause: () => tell("pause", `Pausing ${ticket.number}`),
    resume: () =>
      void first.ready(ticket.appId).then((yes) => {
        if (yes) tell("continue", `Continuing ${ticket.number}`);
      }),
    cancel: () => send("cancel", `Cancelling ${ticket.number}`),
    dialog: first.dialog,
  };
}

type Field = "owner" | "title" | "release" | "limit";

export function Actions({
  ticket,
  app,
  people,
  releases,
  commands,
  reload,
}: {
  ticket: Ticket;
  app: AppShort | undefined;
  people: PersonShort[];
  releases: Release[] | undefined;
  commands: Commands;
  reload: () => void;
}) {
  const { me, ask, done } = useParts();
  const [field, setField] = useState<Field>();
  const [promoting, setPromoting] = useState(false);
  const [takingBack, setTakingBack] = useState(false);

  const edit = may(me, "tickets", "edit", ticket.ownerId);
  const steer = may(me, "running", "edit", ticket.ownerId);
  const rule =
    app?.decisionRules?.budget ??
    decisionDefaults.decisions.find((d) => d.key === "budget");
  const budget =
    me.alone ||
    me.person.roles.some(
      (role) => role === "owner" || rule?.roles.includes(role),
    );
  const stoppable = !["ready_to_release", "released", "cancelled"].includes(
    ticket.state,
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `asmodeus://open/tickets/${ticket.number}`,
      );
      done(`Copied the app link to ${ticket.number}.`);
    } catch {
      done("Could not copy.");
    }
  };

  const items: MenuItem[] = [
    { label: "Copy link", note: "app link", onSelect: () => void copy() },
  ];
  const add = (when: boolean, item: MenuItem) => when && items.push(item);
  const open = (next: Field) => () => setField(next);
  add(edit && !me.alone, { label: "Change owner", onSelect: open("owner") });
  add(edit, { label: "Edit title", onSelect: open("title") });
  add(edit && !!releases && may(me, "releases", "edit"), {
    label: "Move to another release",
    onSelect: open("release"),
  });
  add(edit && budget && may(me, "costs", "view"), {
    label: "Change the limit",
    onSelect: open("limit"),
  });
  add(staysOut([ticket]) && may(me, "ideas", "view"), {
    label: "Make it a product",
    note: "prototype",
    onSelect: () => setPromoting(true),
  });
  add(
    steer && !isOver(ticket),
    isPaused(ticket)
      ? { label: "Continue", onSelect: commands.resume }
      : { label: "Pause", onSelect: commands.pause },
  );
  add(
    mayTakeBack(
      me,
      ticket,
      releases?.find((r) => r.id === ticket.releaseId),
    ),
    {
      label: "Take it back",
      note: "out of main",
      onSelect: () => setTakingBack(true),
    },
  );
  add(may(me, "cancel", "on") && stoppable, {
    label: "Cancel ticket",
    danger: true,
    onSelect: () =>
      ask({
        title: `Cancel ${ticket.number}?`,
        text: "Its agents stop and its open decisions are closed. The branch is kept. This cannot be undone.",
        confirmLabel: "Cancel ticket",
        danger: true,
        run: commands.cancel,
      }),
  });

  return (
    <>
      <Menu
        align="end"
        items={items}
        trigger={<IconButton icon="more" label="More actions" />}
      />
      {promoting && (
        <Promote
          item={{ ...ticket, kind: "ticket" }}
          onClose={() => setPromoting(false)}
        />
      )}
      {takingBack && (
        <TakeBack
          ticket={ticket}
          app={app}
          onClose={() => setTakingBack(false)}
          reload={reload}
        />
      )}
      {field && (
        <Change
          field={field}
          ticket={ticket}
          people={people}
          releases={releases ?? []}
          onClose={() => setField(undefined)}
          reload={reload}
        />
      )}
    </>
  );
}

const titles: Record<Field, string> = {
  owner: "Change owner",
  title: "Edit title",
  release: "Move to another release",
  limit: "Change the limit",
};

function Change({
  field,
  ticket,
  people,
  releases,
  onClose,
  reload,
}: {
  field: Field;
  ticket: Ticket;
  people: PersonShort[];
  releases: Release[];
  onClose: () => void;
  reload: () => void;
}) {
  const { done } = useParts();
  const { outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const before = {
    owner: ticket.ownerId,
    title: ticket.title,
    release: ticket.releaseId ?? "",
    limit: String(ticket.limit ?? ""),
  }[field];
  const [value, setValue] = useState(before);
  const [wrong, setWrong] = useState<string>();

  const save = () => {
    const typed = value.trim();
    const usd = Number(typed.replace("$", ""));
    if (field === "title" && !typed) return setWrong("Write a title.");
    if (field === "limit" && (!typed || !(usd >= 0))) {
      return setWrong("Write an amount in dollars.");
    }
    if (typed === before) return onClose();
    const send = () =>
      outbox.change(
        `/tickets/${ticket.id}`,
        {
          revision: ticket.revision,
          ...{
            owner: { ownerId: typed },
            title: { title: typed },
            release: { releaseId: typed },
            limit: { limit: usd },
          }[field],
        },
        `The change of ${ticket.number}`,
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

  const options =
    field === "owner"
      ? people
          .filter((p) => p.status === "active" || p.id === before)
          .map((p) => ({ value: p.id, label: p.name }))
      : [
          { value: "", label: "No release" },
          ...releases
            .filter(
              (r) =>
                r.id === before ||
                (r.appId === ticket.appId &&
                  r.state !== "released" &&
                  r.state !== "cancelled"),
            )
            .map((r) => ({ value: r.id, label: `${r.number} · ${r.name}` })),
        ];
  const error = wrong ?? refused;

  return (
    <FormDialog
      title={titles[field]}
      lost={value !== before ? "The change is not saved." : undefined}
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
          {field === "owner" || field === "release" ? (
            <Choice
              label={field === "owner" ? "Owner" : "Release"}
              options={options}
              value={value}
              onValueChange={setValue}
              {...(error && { error })}
            />
          ) : (
            <TextField
              label={field === "title" ? "Title" : "Limit in dollars"}
              value={value}
              onChange={(event) => {
                setWrong(undefined);
                setValue(event.target.value);
              }}
              {...(error && { error })}
            />
          )}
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
