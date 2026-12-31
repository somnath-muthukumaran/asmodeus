// The step that finds the code: where it is, what is in it, and what is missing
// before agents could work on it.
import type { AppShort, FoundRepository } from "@asmodeus/contracts";
import {
  Button,
  Checkbox,
  Choice,
  PageState,
  Spinner,
  Status,
  TextField,
} from "@asmodeus/ui";
import { useParts } from "../../parts/context.ts";
import { canChooseFolder, chooseFolder } from "../../shell/index.ts";
import { HowItStarts } from "./HowItStarts.tsx";
import styles from "./NewApp.module.css";
import type { useConnection } from "./useConnection.ts";
import {
  byWhat,
  callKey,
  callsBetween,
  chosen,
  type Form,
  foundTitle,
  nothingChosen,
  startsWith,
} from "./words.ts";

export type CodeProps = {
  form: Form;
  change: (part: Partial<Form>) => void;
  code: ReturnType<typeof useConnection>;
  apps: Pick<AppShort, "id" | "name">[];
  offline: boolean;
  /** More code for an app that is there. */
  more?: boolean;
};

export function Code(props: CodeProps) {
  const { form, change, code, offline } = props;
  const found = code.connection;
  const repositories = found?.repositories ?? [];

  if (form.connection && !found) {
    return code.refused ? (
      <PageState
        kind="error"
        text={code.refused}
        action={<Button onClick={code.reload}>Try again</Button>}
      />
    ) : (
      <PageState kind="loading" />
    );
  }

  if (found?.state === "looking") {
    return (
      <div className={styles.group}>
        <p role="status" className={styles.line}>
          <Spinner />
          Looking for repositories, languages and start commands
        </p>
        <p className={styles.hint}>Nothing is sent to an AI.</p>
        <div className={styles.line}>
          <Button onClick={code.forget}>Cancel</Button>
        </div>
      </div>
    );
  }

  if (!found || (!repositories.length && found.state === "failed")) {
    return (
      <Source
        {...props}
        failed={found?.state === "failed" ? found.reason : undefined}
      />
    );
  }

  return (
    <div className={styles.parts}>
      {found.state === "failed" && (
        <p role="alert" className={styles.error}>
          {found.reason}
        </p>
      )}
      <section className={styles.group}>
        <div className={styles.head}>
          <h2 className={styles.heading}>{foundTitle(repositories.length)}</h2>
          <Button variant="quiet" onClick={code.forget}>
            Change
          </Button>
        </div>
        {repositories.length > 0 && (
          <ul className={styles.list}>
            {repositories.map((one) => (
              <Repository key={one.key} one={one} {...props} />
            ))}
          </ul>
        )}
      </section>
      {chosen(repositories, form.off).map((one) => (
        <Notices key={one.key} one={one} {...props} />
      ))}
      {found.saved && (
        <p role="status" className={styles.hint}>
          Saved on the branch {found.saved}. The folder stays as it is.
        </p>
      )}
      {code.refused && (
        <p role="alert" className={styles.error}>
          {code.refused}
        </p>
      )}
      {found.state === "changing" ? (
        <p role="status" className={styles.line}>
          <Spinner />
          Saving in Git
        </p>
      ) : (
        repositories.length > 0 && (
          <>
            <Calls {...props} />
            <HowItStarts
              form={form}
              change={change}
              code={code}
              offline={offline}
              more={props.more}
            />
          </>
        )
      )}
    </div>
  );
}

/** Which repository calls which. What stays here is confirmed by going on. */
function Calls({ form, change, code, apps }: CodeProps) {
  const found = code.connection;
  const calls = callsBetween(found, form.off);
  if (!calls.length) return null;
  const nameOf = (key: string) => {
    const one = found?.repositories.find((one) => one.key === key);
    if (!one?.belongsTo) return one?.name ?? key;
    const app = apps.find((app) => app.id === one.belongsTo);
    return `${one.name} (${app?.name ?? "another app"})`;
  };
  return (
    <section className={styles.card} aria-label="Who calls whom">
      <h2 className={styles.heading}>Who calls whom</h2>
      <ul className={styles.calls}>
        {calls.map((one) => {
          const key = callKey(one);
          const out = !!form.offCalls[key];
          const names = `${nameOf(one.caller)} calls ${nameOf(one.called)}`;
          return (
            <li key={key} className={styles.call} data-out={out || undefined}>
              <span>
                <strong>{nameOf(one.caller)}</strong>
                <span role="img" aria-label=" calls ">
                  {" → "}
                </span>
                <strong>{nameOf(one.called)}</strong>{" "}
                <span className={styles.command}>{byWhat(one)}</span>
              </span>
              <Button
                variant="quiet"
                aria-label={`${out ? "Take back in" : "Leave out"}: ${names}`}
                onClick={() =>
                  change({ offCalls: { ...form.offCalls, [key]: !out } })
                }
              >
                {out ? "Take back in" : "Leave out"}
              </Button>
            </li>
          );
        })}
      </ul>
      <p className={styles.hint}>
        When one side changes, the other is checked too. Agents only read what
        belongs to another app. Leave out what is wrong.
      </p>
    </section>
  );
}

function Source({
  form,
  change,
  code,
  offline,
  failed,
}: CodeProps & { failed?: string | undefined }) {
  const folder = form.kind === "folder";
  const from = form.from.trim();
  const look = () => {
    change({ ...nothingChosen, step: 1 });
    code.look(from);
  };
  const choose = async () => {
    const path = await chooseFolder();
    if (path) change({ from: path });
  };
  return (
    <form
      className={styles.parts}
      onSubmit={(event) => {
        event.preventDefault();
        if (from && !offline) look();
      }}
    >
      {code.gone && (
        <p role="alert" className={styles.notice}>
          What was found here is gone. Look at the code again.
        </p>
      )}
      <Choice
        label="Where the code comes from"
        options={[
          {
            value: "folder",
            label: "A folder on this computer",
            lines: ["It can hold one repository or many"],
          },
          {
            value: "address",
            label: "The address of a repository",
            lines: ["It is copied to this computer"],
          },
        ]}
        value={form.kind}
        onValueChange={(kind) =>
          change({ kind: kind as Form["kind"], from: "" })
        }
      />
      <TextField
        label={folder ? "Folder" : "Address"}
        placeholder={
          folder
            ? "For example: ~/work/billing"
            : "For example: https://git.example.com/acme/shop.git"
        }
        value={form.from}
        onChange={(event) => change({ from: event.target.value })}
        {...(failed && { error: failed })}
      />
      {code.refused && (
        <p role="alert" className={styles.error}>
          {code.refused}
        </p>
      )}
      <div className={styles.line}>
        {folder && canChooseFolder() && (
          <Button onClick={() => void choose()}>Choose a folder</Button>
        )}
        <Button type="submit" busy={code.busy} disabled={!from || offline}>
          Look at the code
        </Button>
      </div>
    </form>
  );
}

function state(one: FoundRepository, out: boolean, apps: CodeProps["apps"]) {
  if (one.belongsTo) {
    const app = apps.find((app) => app.id === one.belongsTo);
    return {
      tone: "neutral" as const,
      word: `Belongs to ${app?.name ?? "another app"}`,
    };
  }
  if (out) return { tone: "neutral" as const, word: "Left out" };
  const [missing] = one.missing;
  if (missing) {
    return { tone: "warn" as const, word: `${missing.name} is missing` };
  }
  if (one.git === "none") return { tone: "warn" as const, word: "No Git" };
  if (one.git === "empty") {
    return { tone: "warn" as const, word: "Nothing saved yet" };
  }
  return { tone: "good" as const, word: "Ready" };
}

function Repository({
  one,
  form,
  change,
  apps,
}: CodeProps & { one: FoundRepository }) {
  const out = !!one.belongsTo || !!form.off[one.key];
  return (
    <li className={styles.row}>
      <Checkbox
        label={one.name}
        {...(one.languages.length && { hint: one.languages.join(", ") })}
        checked={!out}
        disabled={!!one.belongsTo}
        onCheckedChange={(checked) =>
          change({
            off: { ...form.off, [one.key]: !checked },
            confirmed: false,
          })
        }
      />
      <span className={styles.command}>
        {startsWith(one, form.runs[one.key])}
      </span>
      <Status plain {...state(one, out, apps)} />
    </li>
  );
}

/** What stands between a repository and the work on it. */
function Notices({ one, code, offline }: CodeProps & { one: FoundRepository }) {
  const { done } = useParts();
  const idle = !code.busy && !offline && code.connection?.state !== "changing";
  const copy = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      done("Copied. Paste it into Terminal.");
    } catch {
      done("Could not copy.");
    }
  };
  return (
    <>
      {one.missing.map(({ name, command }) => (
        <div key={name} role="alert" className={styles.notice}>
          <span>
            {one.name} needs {name}, and it is not on this computer.
            {command && (
              <>
                {" "}
                Install it with: <code>{command}</code>
              </>
            )}
          </span>
          {command && <Button onClick={() => void copy(command)}>Copy</Button>}
          <Button disabled={!idle} onClick={() => code.step({ do: "look" })}>
            Check again
          </Button>
        </div>
      ))}
      {one.git !== "ready" && (
        <div className={styles.notice}>
          <span>
            {one.git === "none"
              ? `${one.name} has no Git.`
              : `Nothing of ${one.name} is saved in Git yet.`}{" "}
            Agents work on what is saved there. Files that look like secrets are
            left out.
          </span>
          <Button
            disabled={!idle}
            onClick={() => code.step({ do: "begin_git", key: one.key })}
          >
            Start Git and save everything as the first commit
          </Button>
        </div>
      )}
      {one.git === "ready" && one.unsaved > 0 && (
        <div className={styles.notice}>
          <span>
            {one.name}: Agents work on the last saved state.{" "}
            {one.unsaved === 1
              ? "1 changed file is"
              : `${one.unsaved} changed files are`}{" "}
            not in it. The folder stays as it is.
          </span>
          <Button
            disabled={!idle}
            onClick={() => code.step({ do: "save_changes", key: one.key })}
          >
            Save them on a branch
          </Button>
        </div>
      )}
    </>
  );
}

/** Why the step cannot be left yet, or nothing. */
export function codeHint({ form, code }: Pick<CodeProps, "form" | "code">) {
  const found = code.connection;
  if (!found || (!found.repositories.length && found.state === "failed")) {
    return "Look at the code to go on.";
  }
  if (found.state === "looking") return "Nothing is sent to an AI.";
  if (found.state === "changing" || found.state === "starting") {
    return "This takes a moment.";
  }
  const belong = chosen(found.repositories, form.off);
  if (!belong.length) return "Keep at least one repository.";
  const missing = belong.find((one) => one.missing.length);
  if (missing) {
    return `Install ${missing.missing[0]?.name} and check again, or leave out ${missing.name}.`;
  }
  const unsaved = belong.find((one) => one.git !== "ready");
  if (unsaved) return `Start Git for ${unsaved.name}, or leave it out.`;
  return undefined;
}
