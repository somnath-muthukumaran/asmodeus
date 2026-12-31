// A new app: its name, its code and how careful agents are with it. Nothing is
// made before the last step.
import {
  type AppShort,
  may,
  type PersonShort,
  type NewApp as Wanted,
} from "@asmodeus/contracts";
import {
  Button,
  Choice,
  EmptyState,
  Icon,
  PageState,
  SettingsGroup,
  SettingsRow,
  Spinner,
  Steps,
  TextField,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../app/api.ts";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { ActButton } from "../../parts/ActButton.tsx";
import { useParts } from "../../parts/context.ts";
import { useStrategies } from "../../parts/strategies.ts";
import { useRun } from "../home/useRun.ts";
import { useAfterApp } from "../setup/steps.ts";
import { Code, codeHint } from "./Code.tsx";
import styles from "./NewApp.module.css";
import { People } from "./People.tsx";
import { Request } from "./Request.tsx";
import { useConnection } from "./useConnection.ts";
import {
  callKey,
  callsBetween,
  chosen,
  empty,
  type Form,
  firstQuestion,
  keyFrom,
  keyPattern,
  listed,
  peopleHint,
  stepsFor,
  strategies,
  titles,
} from "./words.ts";

export function NewApp() {
  const { me, go, back } = useParts();
  const { connection: line } = useSession();
  const { after, label } = useAfterApp();
  const apps = useLoaded<AppShort[]>("/apps", ["app"]);
  const draft = useDraft(me.person.id, "new-app", empty);
  const { data: list, rows, at } = useStrategies();
  const form = { ...empty, ...draft.value };
  // One that the organisation chose for new apps is the answer until the person
  // gives another one.
  const usual = list?.defaultChosen ? list.defaultKey : undefined;
  if (usual && !form.strategy) form.strategy = usual;
  // The newest, also for an answer that comes later.
  const latest = useRef(form);
  latest.current = form;
  const change = (part: Partial<Form>) => {
    latest.current = { ...latest.current, ...part };
    draft.change(latest.current);
  };
  const code = useConnection(form.connection, (connection) =>
    change({ connection }),
  );
  const [made, setMade] = useState<{
    app: AppShort;
    strategy: string;
    people: number;
  }>();
  const offline = line.wait !== undefined;
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const active = people.data?.filter((one) => one.status !== "deactivated");
  const team = [
    me.person.id,
    ...(form.people ?? []).filter((id) => id !== me.person.id),
  ];
  const steps = stepsFor(me.alone);
  const last = steps.length - 1;

  const found = code.connection;
  // The later steps need the code that was looked at.
  const step = Math.min(
    form.step,
    form.connection && (!found || found.repositories.length) ? last : 1,
  );
  const waits = step > 1 && !found;

  // The title of a new step takes the focus, but not that of the first one.
  const title = useRef<HTMLHeadingElement>(null);
  const shown = useRef<string>(undefined);
  const now = made ? "made" : String(step);
  useEffect(() => {
    if (shown.current !== undefined && shown.current !== now) {
      title.current?.focus();
    }
    shown.current = now;
  }, [now]);

  const leave = () => (back?.onClick ?? (() => go("/", true)))();
  const head = (
    <div className={styles.way}>
      <Button variant="quiet" onClick={leave}>
        <Icon name="chevron" className={styles.before ?? ""} />
        Back
      </Button>
      <span className={styles.hint}>
        {me.organisation ? `${me.organisation.name} · ` : ""}New app
      </span>
    </div>
  );

  if (!may(me, "apps", "on")) {
    return (
      <div className={styles.page}>
        {head}
        <div className={styles.content}>
          <Request onLeave={leave} />
        </div>
      </div>
    );
  }

  const taken = apps.data ?? [];
  const name = form.name.trim();
  const key = form.key ?? keyFrom(form.name);
  const nameTaken = taken.some(
    (app) => app.name.toLowerCase() === name.toLowerCase(),
  );
  const keyTaken = taken.some((app) => app.key === key);
  const nameOk = name.length >= 3 && !nameTaken;
  const keyOk = keyPattern.test(key) && !keyTaken;

  const hint = [
    !nameOk || !keyOk
      ? "Enter a name of 3 letters or more and a key to go on."
      : undefined,
    codeHint({ form, code }),
    form.strategy ? undefined : "Choose one to go on.",
    step < last ? peopleHint(active, team) : undefined,
  ][step];

  if (made) {
    return (
      <div className={styles.page}>
        {head}
        <div className={styles.content}>
          <Steps label="Steps" steps={steps} current={steps.length} />
          <h1 ref={title} tabIndex={-1} className={styles.title}>
            {made.app.name} is ready
          </h1>
          <p className={styles.text}>
            Key {made.app.key} · {at(made.strategy)?.strategy.name}
            {!me.alone &&
              ` · ${made.people} ${made.people === 1 ? "person" : "people"}`}
          </p>
          <div className={styles.line}>
            <Button
              variant="main"
              onClick={() =>
                after(made.app.id, `/first-map?app=${made.app.id}`)
              }
            >
              Let agents read the code
            </Button>
            <Button onClick={() => after(made.app.id)}>{label}</Button>
            <Button
              variant="quiet"
              onClick={() =>
                after(made.app.id, `/settings/apps?open=${made.app.id}`)
              }
            >
              Open its settings
            </Button>
          </div>
          <p className={styles.hint}>
            They draw a first map of what exists. You see the time and the cost
            before it begins.
          </p>
        </div>
      </div>
    );
  }

  const [heading, sub] = titles[steps[step] ?? "Name"] ?? ["", ""];

  return (
    <div className={styles.page}>
      {head}
      <div className={styles.content}>
        <Steps label="Steps" steps={steps} current={step} />
        {draft.found && (
          <p role="status" className={styles.line}>
            You wrote this earlier and did not finish it.
            <Button
              variant="quiet"
              onClick={() => {
                code.forget();
                latest.current = empty;
                draft.clear();
              }}
            >
              Start again
            </Button>
          </p>
        )}
        <div className={styles.words}>
          <h1 ref={title} tabIndex={-1} className={styles.title}>
            {heading}
          </h1>
          <p className={styles.text}>{sub}</p>
        </div>
        {line.title && (
          <PageState kind="offline" text="You can go on when it is back." />
        )}
        {apps.error ? (
          <PageState
            kind="error"
            text={apps.error}
            action={<Button onClick={apps.reload}>Try again</Button>}
          />
        ) : apps.loading || (waits && !code.refused) ? (
          <PageState kind="loading" />
        ) : (
          <>
            {step === 0 && (
              <form
                className={styles.parts}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (nameOk && keyOk) change({ step: 1 });
                }}
              >
                <TextField
                  label="Name"
                  placeholder="For example: Billing Service"
                  maxLength={80}
                  value={form.name}
                  onChange={(event) => change({ name: event.target.value })}
                  {...(nameTaken && {
                    error:
                      "There is already an app with this name. Choose another one.",
                  })}
                />
                <TextField
                  label="Key"
                  placeholder="e.g. BIL"
                  value={key}
                  onChange={(event) =>
                    change({
                      key: event.target.value
                        .toUpperCase()
                        .replace(/[^A-Z]/g, "")
                        .slice(0, 4),
                    })
                  }
                  {...(keyTaken
                    ? { error: `${key} is already used by another app.` }
                    : key && !keyOk
                      ? { error: "Two to four capital letters." }
                      : {
                          hint: key
                            ? `Tickets will be ${key}-1, ${key}-2 and so on.`
                            : "Two to four capital letters.",
                        })}
                />
                <div className={styles.line}>
                  <span className={styles.hint}>No code yet?</span>
                  <Button variant="quiet" onClick={() => go("/new-product")}>
                    Start something new
                  </Button>
                </div>
                {/* Enter goes on, as the button below does. */}
                <button type="submit" hidden />
              </form>
            )}
            {(step === 1 || (waits && code.refused)) && (
              <Code
                form={form}
                change={change}
                code={code}
                apps={taken}
                offline={offline}
              />
            )}
            {step === 2 && !waits && (
              <div className={styles.parts}>
                <Choice
                  label="What fits"
                  options={firstQuestion(rows)}
                  value={form.strategy}
                  onValueChange={(strategy) => change({ strategy })}
                />
                <Choice
                  label="Or choose one yourself"
                  options={strategies(rows, usual)}
                  value={form.strategy}
                  onValueChange={(strategy) => change({ strategy })}
                />
              </div>
            )}
            {step === 3 && step < last && !waits && (
              <People
                people={active}
                me={me.person.id}
                ids={team}
                error={people.error}
                onRetry={people.reload}
                onChange={(people) => change({ people })}
              />
            )}
            {step === last && found && (
              <Review
                form={form}
                change={change}
                code={code}
                name={name}
                appKey={key}
                team={(active ?? []).filter((one) => team.includes(one.id))}
                ids={team}
                onMade={(app) => {
                  setMade({
                    app,
                    strategy: form.strategy,
                    people: team.length,
                  });
                  latest.current = empty;
                  draft.clear();
                }}
              />
            )}
          </>
        )}
        <div className={styles.foot}>
          {step > 0 && (
            <Button onClick={() => change({ step: step - 1 })}>Previous</Button>
          )}
          <span className={styles.hint} role="status">
            {hint ?? `Step ${step + 1} of ${steps.length}`}
          </span>
          {step < last && (
            <Button
              variant="main"
              className={styles.next ?? ""}
              disabled={!!hint || apps.loading}
              onClick={() => change({ step: step + 1 })}
            >
              Continue
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Review({
  form,
  change,
  code,
  name,
  appKey,
  team,
  ids,
  onMade,
}: {
  form: Form;
  change: (part: Partial<Form>) => void;
  code: ReturnType<typeof useConnection>;
  name: string;
  appKey: string;
  team: PersonShort[];
  ids: string[];
  onMade: (app: AppShort) => void;
}) {
  const { me } = useParts();
  const { api } = useSession();
  const { at } = useStrategies();
  const { busy, refused, run } = useRun();
  const found = code.connection;
  const belong = chosen(found?.repositories ?? [], form.off);
  const names = belong.map((one) => one.name).join(", ");
  const rows = [
    { label: "Name", text: `${name} · key ${appKey}`, step: 0 },
    {
      label: belong.length > 1 ? "Repositories" : "Code",
      text: `${names} · ${found?.from ?? ""}`,
      step: 1,
    },
    {
      label: "Strategy",
      text: at(form.strategy)?.strategy.name ?? "",
      step: 2,
    },
    ...(me.alone
      ? []
      : [
          {
            label: "People",
            text: listed(team.map((one) => one.name)),
            step: 3,
          },
        ]),
  ];
  const create = () =>
    run(async () => {
      try {
        const app = await api.request<AppShort>("/apps", {
          method: "POST",
          body: {
            name,
            key: appKey,
            strategy: form.strategy,
            connectionId: form.connection,
            peopleIds: ids,
            repositories: belong.map((one) => ({
              key: one.key,
              run: form.runs[one.key] ?? one.run,
            })),
            addRules: form.addRules.filter((key) =>
              belong.some((one) => one.key === key && !one.hasRules),
            ),
            addTests: form.addTests && belong.some((one) => !one.hasTests),
            calls: callsBetween(found, form.off).filter(
              (one) => !form.offCalls[callKey(one)],
            ),
          } satisfies Wanted,
        });
        onMade(app);
      } catch (reason) {
        if (reason instanceof ApiError && reason.code === "not_found") {
          code.lost();
          change({ step: 1 });
        }
        throw reason;
      }
    });

  if (!belong.length) {
    return <EmptyState title="Keep at least one repository." />;
  }
  return (
    <div className={styles.parts}>
      <SettingsGroup>
        {rows.map((row) => (
          <SettingsRow key={row.label} label={row.label} text={row.text}>
            <Button
              variant="quiet"
              aria-label={`Change ${row.label.toLowerCase()}`}
              onClick={() => change({ step: row.step })}
            >
              Change
            </Button>
          </SettingsRow>
        ))}
      </SettingsGroup>
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
      {busy && (
        <p role="status" className={styles.line}>
          <Spinner />
          {`Connecting ${belong.length === 1 ? "1 repository" : `${belong.length} repositories`}${me.alone ? "" : ` and adding ${ids.length === 1 ? "1 person" : `${ids.length} people`}`}`}
        </p>
      )}
      <div className={styles.line}>
        <ActButton variant="main" busy={busy} onClick={create}>
          Create
        </ActButton>
      </div>
    </div>
  );
}
