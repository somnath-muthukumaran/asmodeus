// One person beside the list: their role, their apps and what they may do.
import type {
  AppShort,
  PersonHolds,
  PersonRow,
  Role,
} from "@asmodeus/contracts";
import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  Checkbox,
  Choice,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { Time } from "../../../parts/time.tsx";
import { providerName } from "../../running/rows.ts";
import { connections } from "../providers/words.ts";
import styles from "../Settings.module.css";
import { Away } from "./Away.tsx";
import { Leave, titles } from "./Leave.tsx";
import type { Run, Send } from "./usePeople.ts";
import {
  dayText,
  difference,
  inviteRoles,
  mayLines,
  oneRole,
  onlyOwner,
  roleLocked,
  roles,
  rolesOf,
} from "./words.ts";

export function Panel({
  person,
  people,
  apps,
  edits,
  busy,
  refused,
  run,
  send,
  reload,
}: {
  person: PersonRow;
  people: readonly PersonRow[];
  apps: readonly AppShort[];
  edits: boolean;
  busy: boolean;
  refused: string | undefined;
  run: Run;
  send: Send;
  reload: () => void;
}) {
  const { me, done, ask } = useParts();
  const { connection } = useSession();
  const [asked, setAsked] = useState<Role>();
  const [open, setOpen] = useState<"leave" | "away">();
  const own = person.id === me.person.id;
  const { status, name } = person;
  const ownerOnly =
    person.roles.includes("owner") && !me.person.roles.includes("owner");
  const locked = roleLocked(person, people, me.person, me.access, edits);
  const still = busy || !!connection.wait;
  const changes = edits && !ownerOnly && status !== "deactivated";
  const role = person.roles.length === 1 ? person.roles[0] : undefined;
  const theirs = apps.filter((app) => person.appIds.includes(app.id));
  const nameOf = (id: string) =>
    people.find((one) => one.id === id)?.name ?? "Somebody";

  const setRole = (next: Role) =>
    run(async () => {
      await send("PATCH", person.id, "", { role: next });
      setAsked(undefined);
      done(
        `${name} is now ${oneRole(next)}.`,
        role && (() => send("PATCH", person.id, "", { role })),
      );
    });
  const setApps = (appIds: string[]) => {
    if (!appIds.length) {
      done(`${name} needs at least one app. Deactivate them instead.`);
      return;
    }
    const before = person.appIds;
    run(async () => {
      await send("PATCH", person.id, "", { appIds });
      done(
        `Changed the apps of ${name}.`,
        before.length
          ? () => send("PATCH", person.id, "", { appIds: before })
          : undefined,
      );
    });
  };

  return (
    <Beside label={`Details of ${name}`}>
      <div className={styles.who}>
        <span aria-hidden="true">
          <Avatar name={name} />
        </span>
        <div className={styles.intro}>
          <h2 className={styles.name}>{name}</h2>
          {person.email && <p className={styles.small}>{person.email}</p>}
        </div>
      </div>
      {locked && <p className={styles.small}>{locked}</p>}
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      {status === "invited" && (
        <div className={styles.part}>
          <p className={styles.small}>
            Invited as {rolesOf(person)}
            {person.invitedAt && (
              <>
                {" "}
                <Time at={person.invitedAt} />
              </>
            )}
            .{person.declinedAt && ` ${name} said no.`}
          </p>
          {edits && (
            <span className={styles.buttons}>
              <Button
                disabled={still}
                onClick={() =>
                  run(async () => {
                    await send("POST", person.id, "/invitation");
                    done(`Invited ${person.email} again.`);
                  })
                }
              >
                Invite again
              </Button>
              <Button
                disabled={still}
                onClick={() =>
                  ask({
                    title: `Cancel the invite to ${person.email}?`,
                    text: "They can no longer join. You can invite them again later.",
                    confirmLabel: "Cancel invite",
                    danger: true,
                    run: async () => {
                      await send("DELETE", person.id, "/invitation");
                      done(`Cancelled the invite to ${person.email}.`);
                    },
                  })
                }
              >
                Cancel invite
              </Button>
            </span>
          )}
        </div>
      )}
      <Choice
        label="Role"
        options={(status === "invited" ? inviteRoles : roles).map((one) => ({
          ...one,
          disabled:
            one.value === "owner" &&
            !me.person.roles.includes("owner") &&
            !person.roles.includes("owner"),
        }))}
        value={asked ?? role ?? ""}
        disabled={!!locked || still}
        onValueChange={(next) => {
          if (next === role) setAsked(undefined);
          else if (status === "invited") setRole(next as Role);
          else setAsked(next as Role);
        }}
      />
      {asked && !locked && (
        <Asked
          person={person}
          to={asked}
          apps={theirs}
          still={still}
          onCancel={() => setAsked(undefined)}
          onConfirm={() => setRole(asked)}
        />
      )}
      {apps.length > 0 && (
        <fieldset className={styles.checks}>
          <legend className={styles.heading}>Apps</legend>
          {apps.map((app) => (
            <Checkbox
              key={app.id}
              label={app.name}
              checked={person.appIds.includes(app.id)}
              disabled={!changes || still}
              onCheckedChange={(on) =>
                setApps(
                  on
                    ? [...person.appIds, app.id]
                    : person.appIds.filter((id) => id !== app.id),
                )
              }
            />
          ))}
        </fieldset>
      )}
      <BesideBlock heading={`What ${name} may do`}>
        {mayLines(me.access, person, theirs).map((line) => (
          <BesideRow key={line.title} {...line} />
        ))}
        <BesideRow
          title="Providers"
          note={
            status === "invited"
              ? "Signs in after accepting"
              : person.tools
                  .map(
                    (one) =>
                      `${providerName(one.tool)}: ${connections[one.state].word.toLowerCase()}`,
                  )
                  .join(" · ")
          }
        />
      </BesideBlock>
      {status === "active" && person.standIn && (
        <p className={styles.small}>
          {own ? "You are" : `${name} is`} away until{" "}
          {dayText(person.standIn.backOn)}. {nameOf(person.standIn.personId)}{" "}
          can decide too.
        </p>
      )}
      <span className={styles.buttons}>
        {status === "active" && (own || (edits && !ownerOnly)) && (
          <Button
            disabled={still}
            onClick={() =>
              person.standIn
                ? run(async () => {
                    await send("DELETE", person.id, "/stand-in");
                    done(
                      own
                        ? "You decide alone again."
                        : `${name} decides alone again.`,
                    );
                  })
                : setOpen("away")
            }
          >
            {person.standIn ? "End the time away" : "Name a stand-in"}
          </Button>
        )}
        {status === "active" &&
          edits &&
          !own &&
          !ownerOnly &&
          !onlyOwner(person, people) && (
            <Button
              variant="danger"
              disabled={still}
              onClick={() => setOpen("leave")}
            >
              Deactivate {name}
            </Button>
          )}
        {status === "deactivated" && edits && !ownerOnly && (
          <Button
            disabled={still}
            onClick={() =>
              run(async () => {
                await send("POST", person.id, "/reactivate");
                done(
                  `${name} is active again. What was handed over stays where it is.`,
                );
              })
            }
          >
            Reactivate {name}
          </Button>
        )}
      </span>
      {open === "away" && (
        <Away
          person={person}
          onClose={() => {
            setOpen(undefined);
            reload();
          }}
        />
      )}
      {open === "leave" && (
        <Leave
          person={person}
          people={people}
          onlyLead={
            person.roles.includes("lead") &&
            !people.some(
              (one) =>
                one.id !== person.id &&
                one.status === "active" &&
                one.roles.includes("lead"),
            )
          }
          reload={reload}
          onClose={() => setOpen(undefined)}
        />
      )}
    </Beside>
  );
}

/** What becomes different with another role, before it is. */
function Asked({
  person,
  to,
  apps,
  still,
  onCancel,
  onConfirm,
}: {
  person: PersonRow;
  to: Role;
  apps: readonly AppShort[];
  still: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { me } = useParts();
  const { data, error } = useLoaded<PersonHolds>(
    `/people/${encodeURIComponent(person.id)}/holds`,
    ["decision", "ticket", "person"],
  );
  // The roles above fill the panel, so the question comes to where it is seen.
  const box = useRef<HTMLElement>(null);
  const loaded = !!data;
  useEffect(() => {
    if (loaded && to) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [loaded, to]);
  const { loses, gains } = difference(me.access, person.roles, to, apps);
  const { name } = person;
  const waits = data?.decisions ?? [];
  const tickets = data?.tickets ?? [];
  return (
    <section ref={box} className={styles.asked} aria-label="Change the role">
      <h3 className={styles.question}>
        Make {name} {oneRole(to)}?
      </h3>
      {loses.length > 0 && (
        <p className={styles.loses}>Loses: {loses.join(", ")}</p>
      )}
      {gains.length > 0 && (
        <p className={styles.gains}>Gains: {gains.join(", ")}</p>
      )}
      {data && (
        <p className={styles.text}>
          {waits.length
            ? `${waits.length === 1 ? "1 decision waits" : `${waits.length} decisions wait`} for ${name}: ${titles(waits, " · ").replace(/\?$/, "")}. What the new role cannot decide goes to the others with that right, or to the Owner.`
            : `No decision waits for ${name}.`}
        </p>
      )}
      {tickets.length > 0 && (
        <p className={styles.text}>
          {name} keeps {tickets.length === 1 ? "this ticket" : "these tickets"}:{" "}
          {titles(tickets)}. Change the owner on the ticket if needed.
        </p>
      )}
      {error && (
        <p className={styles.refused} role="alert">
          {error}
        </p>
      )}
      <span className={styles.buttons}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          variant="main"
          disabled={still || (!data && !error)}
          onClick={onConfirm}
        >
          Change role
        </Button>
      </span>
    </section>
  );
}
