import { Button, PageState, SettingsGroup } from "@asmodeus/ui";
import { ToolRow } from "../../parts/tools/ToolRow.tsx";
import { useToolChecks } from "../../parts/tools/useToolChecks.ts";
import { tools } from "../../parts/tools/words.ts";
import styles from "./Setup.module.css";

const keys = tools.map((one) => one.key);

export function Providers({
  joined = false,
  onDone,
}: {
  /** Of a person who joined: they can also only read and decide. */
  joined?: boolean;
  onDone: () => void;
}) {
  // Looked up once by itself. What was found before still counts.
  const { checks, check, checking, error, reload, refused } = useToolChecks(
    keys,
    true,
  );
  const works = checks.some((one) => one.state === "works");
  return (
    <>
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          Connect the AI you already pay for
        </h1>
        <p className={styles.text}>
          Asmodeus has no AI of its own. It works with the AI coding tools you
          pay for, such as Claude Code or Codex. Here it looks which ones are on
          this computer and tries each with a tiny task.
        </p>
      </div>
      {error ? (
        <PageState
          kind="error"
          text={error}
          action={<Button onClick={reload}>Try again</Button>}
        />
      ) : (
        <SettingsGroup>
          {checks.map((one) => (
            <ToolRow
              key={one.tool}
              check={one}
              onCheck={() => check([one.tool])}
            />
          ))}
        </SettingsGroup>
      )}
      {refused && (
        <p className={styles.error} role="alert">
          {refused}
        </p>
      )}
      <p className={styles.hint} role="status">
        {works
          ? "One is enough to start. With two, work goes on when one runs out."
          : checking
            ? "Checking what is on this computer."
            : "Continue works as soon as one of these works."}
      </p>
      <div className={styles.buttons}>
        <Button variant="main" disabled={!works} onClick={onDone}>
          Continue
        </Button>
        {joined && !works && (
          <Button variant="quiet" onClick={onDone}>
            Later. I only read and decide
          </Button>
        )}
        {!joined && !works && (!checking || error) && (
          <Button variant="quiet" onClick={onDone}>
            Go on without AI. No agent can work yet
          </Button>
        )}
      </div>
    </>
  );
}
