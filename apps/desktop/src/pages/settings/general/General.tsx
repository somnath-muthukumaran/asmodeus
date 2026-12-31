// Settings of the whole organisation, and where its data lives.
import {
  may,
  type OrganisationChange,
  type General as Settings,
  type WorkDay,
} from "@asmodeus/contracts";
import {
  Button,
  Checkbox,
  Icon,
  PageHead,
  PickMenu,
  SettingsGroup,
  SettingsRow,
  TextField,
  ViewSwitch,
} from "@asmodeus/ui";
import { useEffect, useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { saveFile } from "../../../shell/index.ts";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import { Delete } from "./Delete.tsx";
import { Docs } from "./Docs.tsx";
import own from "./General.module.css";
import { Owners } from "./Owners.tsx";
import { TeamServer } from "./TeamServer.tsx";
import {
  currencies,
  logTimes,
  rateText,
  signedInTimes,
  week,
  zones,
  zoneText,
} from "./words.ts";

/** An export may be large, and the server makes it first. */
const exportWithin = 30 * 60_000;

export type Change = Omit<OrganisationChange, "revision">;
export type PartProps = {
  now: Settings;
  /** Whether this person may change it, and it can be changed. */
  edits: boolean;
  change: (change: Change, said: string, back?: Change) => void;
};

export function General() {
  const { me, back, done } = useParts();
  const { api, connection } = useSession();
  const { data, error, reload } = useLoaded<Settings>("/organisation", [
    "organisation",
    "person",
    "app",
    "repository",
  ]);
  const { refused, run } = useRun();
  const edits = may(me, "settings", "edit") && !me.organisation?.movedTo;
  const owner = me.person.roles.includes("owner") || me.alone;

  const send = async (change: Change) => {
    // Read again, so that taking it back goes on from what stands there then.
    const { revision } = await api.request<Settings>("/organisation");
    await api.request("/organisation", {
      method: "PATCH",
      body: { ...change, revision },
    });
    reload();
  };
  const change: PartProps["change"] = (next, said, before) =>
    run(async () => {
      await send(next);
      done(said, before && (() => send(before)));
    });

  return (
    <div className={styles.page}>
      <PageHead
        title="General"
        text="Settings of the whole organisation, and where its data lives."
        {...(back && { back })}
      />
      <div className={styles.scroll}>
        <div className={styles.detail}>
          <ListState
            loading={!data && !error}
            error={error}
            onRetry={reload}
            total={data && 1}
            empty={{ title: "There is no organisation yet" }}
            offline={connection.state !== "online"}
          >
            {data && (
              <>
                {refused && (
                  <p className={styles.refused} role="alert">
                    {refused}
                  </p>
                )}
                <Organisation
                  {...{ now: data, edits, change }}
                  owner={owner}
                  reload={reload}
                />
                <div className={own.pair}>
                  <TimeAndMoney {...{ now: data, edits, change }} />
                  <TeamServer now={data} owner={owner} reload={reload} />
                  <CodeHosts now={data} />
                  <Docs {...{ now: data, edits, change }} />
                </div>
                {data.storage === "team_server" && (
                  <SignIn {...{ now: data, edits, change }} />
                )}
                <Data {...{ now: data, edits, change }} owner={owner} />
                {owner && !me.organisation?.movedTo && (
                  <Delete name={data.name} />
                )}
              </>
            )}
          </ListState>
        </div>
      </div>
    </div>
  );
}

function Organisation({
  now,
  edits,
  change,
  owner,
  reload,
}: PartProps & { owner: boolean; reload: () => void }) {
  const { me } = useParts();
  const [name, setName] = useState(now.name);
  const [short, setShort] = useState(now.shortName);
  const [wrong, setWrong] = useState(false);
  // Somebody else may change it while the page is open.
  useEffect(() => setName(now.name), [now.name]);
  useEffect(() => setShort(now.shortName), [now.shortName]);
  const differs = name !== now.name || short !== now.shortName;
  return (
    <SettingsGroup heading="Organisation">
      <form
        className={own.pad}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return setWrong(true);
          if (differs) {
            change(
              { name, shortName: short.trim() || now.shortName },
              "The name is changed.",
              { name: now.name, shortName: now.shortName },
            );
          }
        }}
      >
        <div className={own.names}>
          <span className={own.mark} aria-hidden="true">
            {(short || now.shortName).slice(0, 2)}
          </span>
          <TextField
            label="Name"
            value={name}
            maxLength={80}
            readOnly={!edits}
            error={wrong ? "A name is needed" : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setWrong(false);
            }}
          />
          <TextField
            label="Short name"
            value={short}
            maxLength={4}
            readOnly={!edits}
            onChange={(event) => setShort(event.target.value)}
          />
        </div>
        {differs && (
          <div className={styles.buttons}>
            <Button type="submit" variant="main">
              Save the name
            </Button>
            <Button
              onClick={() => {
                setName(now.name);
                setShort(now.shortName);
                setWrong(false);
              }}
            >
              Cancel
            </Button>
          </div>
        )}
        {!me.alone && (
          <Owners now={now} owner={owner && edits} reload={reload} />
        )}
      </form>
    </SettingsGroup>
  );
}

function TimeAndMoney({ now, edits, change }: PartProps) {
  const rate = rateText(now);
  const toggle = (day: WorkDay, on: boolean) => {
    const workDays = week
      .map((one) => one.value)
      .filter((one) => (one === day ? on : now.workDays.includes(one)));
    if (workDays.length) {
      change({ workDays }, "The working week is changed.", {
        workDays: now.workDays,
      });
    }
  };
  return (
    <SettingsGroup heading="Time and money">
      <div className={own.pad}>
        <div className={own.line}>
          <span>Time zone</span>
          {edits ? (
            <PickMenu
              title="Time zone"
              filterLabel="Find a place"
              value={now.timeZone}
              options={zones(now.timeZone)}
              onPick={(timeZone) =>
                change(
                  { timeZone },
                  `The time zone is ${zoneText(timeZone)}.`,
                  {
                    timeZone: now.timeZone,
                  },
                )
              }
              trigger={
                <Button aria-label={`Time zone: ${zoneText(now.timeZone)}`}>
                  {zoneText(now.timeZone)}
                  <Icon name="chevron" />
                </Button>
              }
            />
          ) : (
            <span>{zoneText(now.timeZone)}</span>
          )}
        </div>
        <fieldset className={own.days}>
          <legend>Working week</legend>
          {week.map((day) => (
            <Checkbox
              key={day.value}
              label={day.name}
              checked={now.workDays.includes(day.value)}
              readOnly={
                !edits ||
                // One day has to stay.
                (now.workDays.length === 1 && now.workDays.includes(day.value))
              }
              onCheckedChange={(on) => toggle(day.value, on)}
            />
          ))}
        </fieldset>
        <div className={own.line}>
          <span>Costs shown in</span>
          <ViewSwitch
            label="Currency"
            options={currencies}
            value={now.currency}
            disabled={!edits}
            onValueChange={(value) => {
              const currency = value as Settings["currency"];
              change({ currency }, `Costs are shown in ${currency}.`, {
                currency: now.currency,
              });
            }}
          />
        </div>
        {now.currency !== "USD" && (
          <p className={styles.small}>
            {rate ?? "The rate of today is not known yet, so you see dollars."}{" "}
            The providers bill in dollars, and limits are typed in dollars.
          </p>
        )}
        <p className={styles.small}>
          Sets the defaults for release dates, reminders and quiet hours.
        </p>
      </div>
    </SettingsGroup>
  );
}

/** Only shown: the app uses the Git access that is on the computer. */
function CodeHosts({ now }: { now: Settings }) {
  return (
    <SettingsGroup heading="Code hosts">
      {now.repositories.map((one) => (
        <SettingsRow
          key={one.id}
          label={one.name}
          text={`${one.app} · ${one.host ?? "A folder on a computer"}`}
        />
      ))}
      <div className={`${own.pad} ${own.below}`}>
        <p className={styles.small}>
          {now.repositories.length
            ? "Nothing is connected here. The app uses the Git access that each computer has already."
            : "No app has a repository yet."}
        </p>
      </div>
    </SettingsGroup>
  );
}

function SignIn({ now, edits, change }: PartProps) {
  const { ways, company } = now.ways;
  const others = [
    ...(ways.includes("github") ? ["GitHub"] : []),
    ...(ways.includes("email") ? ["a link by email"] : []),
  ].join(" or ");
  return (
    <SettingsGroup heading="Sign-in">
      <SettingsRow
        label="Stay signed in"
        text="After the last use of a computer. Then agents there finish their step and wait for a new sign-in"
      >
        <ViewSwitch
          label="Stay signed in"
          options={signedInTimes}
          value={String(now.signedInDays)}
          disabled={!edits}
          onValueChange={(value) =>
            change(
              { signedInDays: Number(value) as 7 | 30 | 90 },
              `A computer stays signed in for ${value} days.`,
              { signedInDays: now.signedInDays as 7 | 30 | 90 },
            )
          }
        />
      </SettingsRow>
      <SettingsRow
        label="Company sign-in"
        text={`${
          company
            ? `On. ${company.domains.join(" and ")} sign in with ${company.name}`
            : `Off${others && `. People use ${others}`}`
        }. It is set up in the settings file of the team server.`}
      />
    </SettingsGroup>
  );
}

function Data({ now, edits, change, owner }: PartProps & { owner: boolean }) {
  const { api } = useSession();
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const save = () =>
    run(async () => {
      const file = await api.blob("/organisation/export", exportWithin);
      const day = new Date().toISOString().slice(0, 10);
      const name = `${now.shortName || "organisation"}-export-${day}.zip`;
      if (await saveFile(name.replace(/[^\w.-]+/g, "-"), file)) {
        done("Everything is saved.");
      }
    });
  return (
    <SettingsGroup heading="Data">
      <SettingsRow
        label="Keep run logs and transcripts"
        text="Decisions and docs are kept for good"
      >
        <ViewSwitch
          label="Keep logs"
          options={logTimes}
          value={now.logTime}
          disabled={!edits}
          onValueChange={(value) => {
            const logTime = value as Settings["logTime"];
            change({ logTime }, `Run logs are kept for ${logTime}.`, {
              logTime: now.logTime,
            });
          }}
        />
      </SettingsRow>
      {owner && (
        <SettingsRow
          label="Export everything"
          text="Apps, tickets, decisions and settings as Markdown and JSON"
          below={
            refused && (
              <p className={styles.refused} role="alert">
                {refused}
              </p>
            )
          }
        >
          <Button busy={busy} onClick={save}>
            {busy ? "Preparing…" : "Export"}
          </Button>
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}
