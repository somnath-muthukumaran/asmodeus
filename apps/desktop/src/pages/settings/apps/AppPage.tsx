// One app: its code, who calls whom, its strategy and its people.
import type { AppDetails, PersonShort } from "@asmodeus/contracts";
import {
  Avatar,
  Button,
  Flag,
  PageHead,
  PageState,
  Path,
  SettingsGroup,
  SettingsRow,
} from "@asmodeus/ui";
import { useState } from "react";
import { roleNames, whoCan } from "../../../app/words.ts";
import { useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { useStrategies } from "../../../parts/strategies.ts";
import styles from "../Settings.module.css";
import { about } from "../strategies/words.ts";
import { ChangeStrategy } from "./ChangeStrategy.tsx";
import { Code } from "./Code.tsx";
import { EditApp } from "./EditApp.tsx";
import { ServiceMap } from "./ServiceMap.tsx";
import { useSendApp } from "./useApp.ts";

export function AppPage({
  one,
  all,
  people,
  edits,
  reload,
  onBack,
  onAdd,
}: {
  one: AppDetails;
  all: AppDetails[];
  people: PersonShort[];
  edits: boolean;
  reload: () => void;
  onBack: () => void;
  onAdd: () => void;
}) {
  const { me, ask, done, go } = useParts();
  const apps = useApps();
  const { connection } = useSession();
  const { at, rows } = useStrategies();
  const { send, run, busy, refused } = useSendApp(one.app.id, reload);
  const [open, setOpen] = useState<"edit" | "strategy">();
  const { app } = one;
  const { name, key, archived } = app;
  const may = edits && !archived;
  const wait = connection.wait;
  const fixed = busy || !!wait;
  const strategy = at(app.strategy);

  const archive = (yes: boolean) => send("PUT", "/archived", { archived: yes });
  const restore = () =>
    run(async () => {
      await archive(false);
      done(`${name} is back. Its agents go on where they stopped.`);
    });
  const askArchive = () =>
    ask({
      title: `Archive ${name}?`,
      text: "Agents stop at a safe point and nothing new starts. Tickets, docs and history become read-only. You can restore it any time.",
      confirmLabel: `Archive ${name}`,
      run: async () => {
        await archive(true);
        done(`${name} is archived.`, async () => {
          await archive(false);
        });
      },
    });

  const team = people.filter((person) => app.peopleIds.includes(person.id));
  const body = (
    <div className={styles.detail}>
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      <Code
        one={one}
        may={may}
        fixed={fixed}
        send={send}
        run={run}
        onAdd={onAdd}
      />
      {one.repositories.length > 1 && (
        <ServiceMap one={one} all={all} may={may} send={send} />
      )}
      <SettingsGroup heading="Strategy">
        <SettingsRow
          label={strategy?.strategy.name ?? app.strategy}
          {...(strategy && { text: about(strategy) })}
        >
          <Button
            onClick={() => go(`/settings/strategies?open=${app.strategy}`)}
          >
            Open {strategy?.strategy.name ?? "it"}
          </Button>
          {may && (
            <Button
              disabled={fixed}
              title={wait}
              onClick={() => setOpen("strategy")}
            >
              Change strategy
            </Button>
          )}
        </SettingsRow>
      </SettingsGroup>
      {!archived && (
        <SettingsGroup heading="Its settings">
          {[
            {
              label: "Decisions and limits",
              text: "Who decides what in it, and what it may cost",
              path: "/settings/limits",
            },
            {
              label: "Tools and isolation",
              text: "What agents may use and reach in it",
              path: "/settings/tools",
            },
          ].map(({ label, text, path }) => (
            <SettingsRow key={path} label={label} text={text}>
              <Button
                aria-label={`Open ${label}`}
                onClick={() => {
                  // Those pages show the app that is open.
                  apps.open(app.id);
                  go(path);
                }}
              >
                Open
              </Button>
            </SettingsRow>
          ))}
        </SettingsGroup>
      )}
      {!me.alone && (
        <SettingsGroup heading={`People · ${team.length}`}>
          {team.length === 0 && <SettingsRow label="Nobody yet" />}
          {team.map((person) => (
            <SettingsRow
              key={person.id}
              label={person.name}
              mark={<Avatar name={person.name} />}
              text={person.roles.map((role) => roleNames[role]).join(", ")}
            />
          ))}
        </SettingsGroup>
      )}
    </div>
  );

  return (
    <div className={styles.page}>
      <div className={styles.path}>
        <Path steps={[{ label: "Apps", onClick: onBack }, { label: name }]} />
      </div>
      <PageHead
        title={name}
        text={`Key ${key}. Its tickets are ${key}-1, ${key}-2 and so on.`}
        actions={
          <>
            {archived && <Flag tone="neutral" word="Archived" />}
            {may && (
              <Button
                disabled={fixed}
                title={wait}
                onClick={() => setOpen("edit")}
              >
                Edit
              </Button>
            )}
            {edits &&
              (archived ? (
                <Button
                  variant="main"
                  busy={busy}
                  disabled={!!wait}
                  title={wait}
                  onClick={restore}
                >
                  Restore
                </Button>
              ) : (
                <Button disabled={fixed} title={wait} onClick={askArchive}>
                  Archive
                </Button>
              ))}
          </>
        }
      />
      <div className={styles.scroll}>
        {may ? (
          body
        ) : (
          <PageState
            kind="view_only"
            text={
              archived
                ? "This app is archived. Agents do not work in it, and nothing in it can be changed until it is restored."
                : `${whoCan(me.access, "settings", "edit")} can change this.`
            }
          >
            {body}
          </PageState>
        )}
      </div>
      {open === "edit" && (
        <EditApp
          one={one}
          all={all}
          send={send}
          onClose={() => setOpen(undefined)}
        />
      )}
      {open === "strategy" && strategy && (
        <ChangeStrategy
          app={app}
          from={strategy}
          rows={rows}
          reload={reload}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}
