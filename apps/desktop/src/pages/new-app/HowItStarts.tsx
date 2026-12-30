// Every repository is started once, and the person says whether that is how it
// starts. Here is also what agents will find there: tests and their own rules.
import type {
  ChosenRepository,
  FoundRepository,
  FoundRun,
  StartedPart,
} from "@asmodeus/contracts";
import {
  Button,
  Checkbox,
  Fold,
  Spinner,
  Status,
  TextField,
} from "@asmodeus/ui";
import { useState } from "react";
import { openAddress } from "../../shell/index.ts";
import styles from "./NewApp.module.css";
import type { useConnection } from "./useConnection.ts";
import { chosen, type Form, listed } from "./words.ts";

type Props = {
  form: Form;
  change: (part: Partial<Form>) => void;
  code: ReturnType<typeof useConnection>;
  offline: boolean;
};

export function HowItStarts({ form, change, code, offline }: Props) {
  const found = code.connection;
  const [editing, setEditing] = useState(false);
  if (!found) return null;
  const belong = chosen(found.repositories, form.off);
  const run = (one: FoundRepository) => form.runs[one.key] ?? one.run;
  const ready =
    belong.length > 0 &&
    belong.every((one) => one.git === "ready" && !one.missing.length);
  const starting = found.state === "starting";
  const report = found.start;
  const nameOf = (key: string) =>
    found.repositories.find((one) => one.key === key)?.name ?? key;
  const address = report?.address;

  const start = () => {
    setEditing(false);
    change({ confirmed: false });
    code.step({
      do: "start",
      run: belong.map(
        (one): ChosenRepository => ({ key: one.key, run: run(one) }),
      ),
    });
  };
  const untested = belong.filter((one) => !one.hasTests);

  return (
    <>
      <section className={styles.card} aria-label="How it starts">
        <h2 className={styles.heading}>How it starts</h2>
        <p className={styles.hint}>
          Every repository is started once before agents work on it.
        </p>
        {belong.map((one) => {
          const { settings } = run(one);
          return (
            settings.length > 0 && (
              <p key={one.key} className={styles.hint}>
                {one.name} may not start without these settings:{" "}
                {settings.join(", ")}.
              </p>
            )
          );
        })}
        {starting && (
          <p role="status" className={styles.line}>
            <Spinner />
            {report?.doing ?? "Starting"}
          </p>
        )}
        {report?.testsOnly && <p>Nothing was started: {report.testsOnly}</p>}
        {report?.parts.map((part) => (
          <Part key={part.key} part={part} name={nameOf(part.key)} />
        ))}
        {address && (
          <>
            <div className={styles.line}>
              <Button onClick={() => void openAddress(address)}>
                Open it in the browser
              </Button>
              <span className={styles.command}>{address}</span>
            </div>
            <p className={styles.hint}>
              Others on the same network may reach it while it runs.
            </p>
          </>
        )}
        {found.state === "started" && !editing && (
          <div className={styles.line}>
            {form.confirmed ? (
              <p role="status">You said that this is how it starts.</p>
            ) : (
              <>
                <p>Is this how it starts?</p>
                <Button onClick={() => change({ confirmed: true })}>Yes</Button>
                <Button onClick={() => setEditing(true)}>No, change it</Button>
              </>
            )}
          </div>
        )}
        {editing && !starting ? (
          <Correct
            belong={belong}
            run={run}
            onCancel={() => setEditing(false)}
            onSave={(runs) => {
              change({ runs: { ...form.runs, ...runs }, confirmed: false });
              setEditing(false);
              code.step({
                do: "start",
                run: belong.map((one) => ({
                  key: one.key,
                  run: runs[one.key] ?? run(one),
                })),
              });
            }}
          />
        ) : (
          <div className={styles.line}>
            {!starting && (
              <Button
                busy={code.busy}
                disabled={!ready || offline}
                onClick={start}
              >
                {report || found.state === "failed"
                  ? "Start it again"
                  : "Start it once"}
              </Button>
            )}
            {found.state === "failed" && (
              <Button onClick={() => setEditing(true)}>No, change it</Button>
            )}
            {(starting || found.state === "started") && (
              <Button onClick={() => code.step({ do: "stop" })}>Stop it</Button>
            )}
          </div>
        )}
        {!report && !starting && (
          <p className={styles.hint}>
            You can go on without a start. Then it is not known whether it runs,
            or which tests fail already.
          </p>
        )}
      </section>
      {untested.length > 0 && (
        <Checkbox
          label="Add a small basic set of tests as the first ticket"
          hint={`${listed(untested.map((one) => one.name))} ${untested.length === 1 ? "has" : "have"} no tests.`}
          checked={form.addTests}
          onCheckedChange={(addTests) => change({ addTests })}
        />
      )}
      {belong.map((one) =>
        one.hasRules ? (
          <p key={one.key} className={styles.hint}>
            {one.name} has its own rules for agents. They stay as they are.
          </p>
        ) : (
          one.rules && (
            <section key={one.key} className={styles.group}>
              <Fold title={`Proposed AGENTS.md for ${one.name}`}>
                <pre className={styles.lines}>{one.rules}</pre>
              </Fold>
              <Checkbox
                label={`Add this AGENTS.md to ${one.name}`}
                checked={form.addRules.includes(one.key)}
                onCheckedChange={(add) =>
                  change({
                    addRules: add
                      ? [...form.addRules, one.key]
                      : form.addRules.filter((key) => key !== one.key),
                  })
                }
              />
            </section>
          )
        ),
      )}
    </>
  );
}

const went: Record<
  StartedPart["went"],
  { word: string; tone: "good" | "bad" | "neutral" }
> = {
  waiting: { word: "Waiting", tone: "neutral" },
  started: { word: "Started", tone: "good" },
  ran: { word: "Ran", tone: "good" },
  not_started: { word: "Not started", tone: "neutral" },
  failed: { word: "Did not start", tone: "bad" },
};

function Part({ part, name }: { part: StartedPart; name: string }) {
  const { tests } = part;
  const lines = [...(part.lines ?? []), ...(tests?.lines ?? [])];
  const already = tests?.failed.length ?? 0;
  return (
    <div className={styles.group}>
      <div className={styles.line}>
        <strong>{name}</strong>
        <Status plain {...went[part.went]} />
      </div>
      {part.problem && <p className={styles.error}>{part.problem}</p>}
      {tests?.outcome === "did_not_run" ? (
        <p>The tests did not run.</p>
      ) : (
        tests && (
          <p>
            {tests.passed !== undefined &&
              `${tests.passed} ${tests.passed === 1 ? "test passes" : "tests pass"}. `}
            {tests.passed === undefined &&
              tests.outcome === "passed" &&
              "Its tests pass."}
            {already > 0 &&
              `${already} ${already === 1 ? "fails" : "fail"} already, and agents are not blamed for ${already === 1 ? "it" : "them"}.`}
          </p>
        )
      )}
      {already > 0 && (
        <Fold title={`Tests of ${name} that fail already`}>
          <ul>
            {tests?.failed.map((test) => (
              <li key={test}>{test}</li>
            ))}
          </ul>
        </Fold>
      )}
      {lines.length > 0 && (
        <Fold title={`Technical details of ${name}`}>
          <pre className={styles.lines}>{lines.join("\n")}</pre>
        </Fold>
      )}
    </div>
  );
}

const fields = [
  ["install", "How to install"],
  ["start", "How to start"],
  ["address", "Address"],
  ["readyWhen", "Ready when"],
  ["test", "How to test"],
] as const;

function Correct({
  belong,
  run,
  onSave,
  onCancel,
}: {
  belong: FoundRepository[];
  run: (one: FoundRepository) => FoundRun;
  onSave: (runs: Record<string, FoundRun>) => void;
  onCancel: () => void;
}) {
  const [runs, setRuns] = useState(() =>
    Object.fromEntries(belong.map((one) => [one.key, run(one)])),
  );
  const save = () =>
    onSave(
      Object.fromEntries(
        Object.entries(runs).map(([key, one]) => {
          const kept = { ...one };
          for (const [field] of fields) {
            if (!kept[field]?.trim()) delete kept[field];
          }
          // A person knows how it starts, where nothing was found.
          if (kept.kind === "tests_only" && kept.start) kept.kind = "opens";
          return [key, kept];
        }),
      ),
    );
  return (
    <form
      className={styles.parts}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {belong.map((one) => (
        <fieldset key={one.key} className={styles.fields}>
          <legend>{one.name}</legend>
          {fields.map(([field, label]) => (
            <TextField
              key={field}
              label={label}
              value={runs[one.key]?.[field] ?? ""}
              onChange={(event) =>
                setRuns({
                  ...runs,
                  [one.key]: {
                    ...(runs[one.key] as FoundRun),
                    [field]: event.target.value,
                  },
                })
              }
            />
          ))}
        </fieldset>
      ))}
      <p className={styles.hint}>
        {"{port}"} stands for the port that it is given.
      </p>
      <div className={styles.line}>
        <Button type="submit">Save and start</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
