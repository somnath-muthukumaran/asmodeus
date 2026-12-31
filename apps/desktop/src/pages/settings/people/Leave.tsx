// Before somebody is deactivated: what they hold, and who takes it over.
import type { HandedOver, PersonHolds, PersonRow } from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import { PersonPick } from "./PersonPick.tsx";
import { count } from "./words.ts";

/** A few titles, and how many more there are. */
export function titles(all: { title: string }[], between = ", ") {
  const some = all.length > 4 ? all.slice(0, 3) : all;
  const text = some.map((one) => one.title).join(between);
  return some === all ? text : `${text} and ${all.length - 3} more`;
}

/** What a person holds, a line for each kind. */
export function heldLines(holds: PersonHolds, name: string): string[] {
  const { decisions, tickets, ideas, releases, pages, agents } = holds;
  const named = (all: { title: string }[], one: string, many: string) => {
    const words = count(all.length, one, many);
    return words && `${words}: ${titles(all)}`;
  };
  return [
    count(
      decisions.length,
      `decision waits for ${name}`,
      `decisions wait for ${name}`,
    ),
    named(tickets, "ticket", "tickets"),
    named(ideas, "idea", "ideas"),
    named(releases, "release", "releases"),
    count(pages, "page in Knowledge", "pages in Knowledge"),
    count(
      agents,
      "agent stops on their computer. The work is saved with the ticket",
      "agents stop on their computer. The work is saved with the tickets",
    ),
  ].filter((line) => line !== undefined);
}

export function Leave({
  person,
  people,
  onlyLead,
  reload,
  onClose,
}: {
  person: PersonRow;
  people: readonly PersonRow[];
  onlyLead: boolean;
  reload: () => void;
  onClose: () => void;
}) {
  const { done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const path = `/people/${encodeURIComponent(person.id)}`;
  const { data, error } = useLoaded<PersonHolds>(`${path}/holds`, [
    "decision",
    "ticket",
    "idea",
    "person",
  ]);
  const [picked, setPicked] = useState<string>();
  const heirs = (data?.successors ?? []).flatMap((id) => {
    const one = people.find((p) => p.id === id);
    return one ? [one] : [];
  });
  const to = heirs.find((one) => one.id === picked) ?? heirs[0];
  const lines = data ? heldLines(data, person.name) : [];
  const owns =
    data &&
    data.tickets.length + data.ideas.length + data.releases.length + data.pages;
  const send = () =>
    run(async () => {
      if (!to) return;
      const { others } = await api.request<HandedOver>(`${path}/deactivate`, {
        method: "POST",
        body: { personId: to.id },
      });
      reload();
      const rest = others.length
        ? ` What ${to.name} may not own went to ${others.join(" and ")}.`
        : "";
      done(
        `${person.name} is deactivated.${owns ? ` ${to.name} takes over.${rest}` : ""}`,
      );
      onClose();
    });
  return (
    <FormDialog
      title={`Deactivate ${person.name}?`}
      description={`${person.name} is signed out everywhere and can no longer sign in. You can reactivate them later. What is handed over stays where it is.`}
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.form}>
          {lines.length > 0 && (
            <div className={styles.part}>
              <span className={styles.heading}>What {person.name} holds</span>
              <ul className={styles.always}>
                {lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          {onlyLead && (
            <p className={styles.small}>
              {person.name} is the only Lead. The Owner decides in their place
              until somebody else is Lead.
            </p>
          )}
          <PersonPick
            label={
              owns ? "Who takes it over" : "Who takes over later questions"
            }
            people={heirs}
            value={to?.id}
            onPick={setPicked}
          />
          {(refused ?? error) && (
            <p className={styles.refused} role="alert">
              {refused ?? error}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              variant="danger"
              busy={busy}
              disabled={!data || !to || !!connection.wait}
              onClick={send}
            >
              Deactivate
            </Button>
          </div>
        </div>
      )}
    </FormDialog>
  );
}
