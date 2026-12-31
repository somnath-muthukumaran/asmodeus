// Who is in the organisation, and with which role. Who is shown beside the list
// stands in the address.
import { may } from "@asmodeus/contracts";
import { Avatar, Button, PageHead, RowList, Status, Tabs } from "@asmodeus/ui";
import { useState } from "react";
import { whoCan } from "../../../app/words.ts";
import { useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { Time } from "../../../parts/time.tsx";
import styles from "../Settings.module.css";
import { Invite } from "./Invite.tsx";
import { Panel } from "./Panel.tsx";
import { Permissions } from "./permissions/Permissions.tsx";
import { usePeople } from "./usePeople.ts";
import { page, rolesOf, statuses } from "./words.ts";

/** Somebody who used the app this recently is here now. */
const now = 5 * 60_000;

export function People() {
  const { me, address, go, back } = useParts();
  const { connection } = useSession();
  const { apps } = useApps();
  const { data, error, reload, busy, refused, run, send } = usePeople();
  const [inviting, setInviting] = useState(false);
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const edits = may(me, "people", "edit");
  const show = (id: string) =>
    go(`${page}?${new URLSearchParams({ show: id })}`, true);

  const all = data?.people ?? [];
  // Working alone, whoever is invited is still seen, so that it can be undone.
  const people = me.alone
    ? all.filter((one) => one.status !== "deactivated")
    : all;
  const count = (status: string) =>
    all.filter((one) => one.status === status).length;
  const invited = count("invited");
  const shown =
    people.find((one) => one.id === params.get("show")) ?? people[0];
  const panel = shown && (!me.alone || shown.id !== me.person.id);

  const list = (
    <div
      className={me.alone ? styles.split : `${styles.split} ${styles.inTab}`}
    >
      <div className={styles.main}>
        <RowList
          label="People"
          titleHeader="Person"
          columns={[
            ...(me.alone && !invited
              ? []
              : [{ header: "Role", width: "5.5rem" }]),
            { header: "Status", width: "6.25rem" },
            { header: "Last active", width: "5.5rem" },
          ]}
          current={panel ? shown.id : undefined}
          onOpen={show}
          groups={[
            {
              id: "all",
              rows: people.map((one) => ({
                id: one.id,
                title: one.id === me.person.id ? `${one.name} (you)` : one.name,
                lead: (
                  <span aria-hidden="true">
                    <Avatar name={one.name} />
                  </span>
                ),
                ...(one.email && { note: one.email }),
                cells: [
                  ...(me.alone && !invited ? [] : [rolesOf(one)]),
                  <Status
                    key="status"
                    plain
                    {...(one.declinedAt
                      ? { word: "Said no", tone: "warn" }
                      : statuses[one.status])}
                  />,
                  <LastActive
                    key="active"
                    at={one.activeAt}
                    invitedAt={one.invitedAt}
                    here={one.id === me.person.id}
                  />,
                ],
              })),
            },
          ]}
        />
      </div>
      {panel && (
        <Panel
          key={shown.id}
          person={shown}
          people={all}
          apps={apps}
          edits={edits}
          busy={busy}
          refused={refused}
          run={run}
          send={send}
          reload={reload}
        />
      )}
    </div>
  );

  return (
    <div className={styles.page}>
      <PageHead
        title="People and roles"
        text={
          me.alone
            ? "Only you work here. Roles and permissions appear when somebody joins."
            : `${data ? `${count("active")} people active, ${invited} invited. ` : ""}${whoCan(me.access, "people", "edit")} can change who works where.`
        }
        {...(back && { back })}
        actions={
          edits && (
            <Button
              variant="main"
              disabled={!data || !!connection.wait}
              title={connection.wait}
              onClick={() => setInviting(true)}
            >
              Invite people
            </Button>
          )
        }
      />
      <ListState
        loading={!data && !error}
        error={error}
        onRetry={reload}
        total={data && people.length}
        empty={{ title: "Nobody is here" }}
        viewOnly={edits ? undefined : "people"}
        offline={connection.state !== "online"}
      >
        {me.alone ? (
          list
        ) : (
          <Tabs
            label="People and permissions"
            value={
              params.get("tab") === "permissions" ? "permissions" : "people"
            }
            onValueChange={(tab) =>
              go(tab === "people" ? page : `${page}?tab=${tab}`, true)
            }
            beside={null}
            tabs={[
              { value: "people", label: "People", content: list },
              {
                value: "permissions",
                label: "Permissions",
                content: <Permissions />,
              },
            ]}
          />
        )}
      </ListState>
      {inviting && data && (
        <Invite
          people={all}
          apps={apps}
          sendsEmail={data.sendsEmail}
          onShow={(id) => {
            setInviting(false);
            show(id);
          }}
          onInvited={(first) => {
            setInviting(false);
            reload();
            if (first) show(first);
          }}
          onClose={() => setInviting(false)}
        />
      )}
    </div>
  );
}

function LastActive({
  at,
  invitedAt,
  here,
}: {
  at: string | undefined;
  invitedAt: string | undefined;
  here: boolean;
}) {
  if (here || (at && Date.now() - Date.parse(at) < now)) return "Now";
  if (at) return <Time at={at} />;
  if (!invitedAt) return "–";
  return (
    <span>
      Invited <Time at={invitedAt} />
    </span>
  );
}
