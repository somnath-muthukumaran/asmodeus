import type { ToolCheck, ToolChecks } from "@asmodeus/contracts";
import {
  Button,
  HowTo,
  Mark,
  PageState,
  SettingsGroup,
  SettingsRow,
  Spinner,
  Status,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { useTechnical } from "../../parts/technical.tsx";
import { useRun } from "../home/useRun.ts";
import styles from "./Setup.module.css";
import { howTo, lineOf, tools } from "./words.ts";

/** How often to look while a tool is being checked, in milliseconds. */
const every = 1000;

const letters: Record<string, string> = {
  claude: "CC",
  codex: "CX",
  opencode: "OC",
};

export function Providers({ onDone }: { onDone: () => void }) {
  const { api } = useSession();
  const { done } = useParts();
  const { data, error, reload } = useLoaded<ToolChecks>("/tool-checks", []);
  const { refused, run } = useRun();
  const [technical] = useTechnical();
  const [open, setOpen] = useState<string>();

  const known = data?.tools ?? [];
  const checks = tools.map(
    ({ key }): ToolCheck =>
      known.find((one) => one.tool === key) ?? { tool: key, state: "checking" },
  );
  const check = (keys: string[]) =>
    run(async () => {
      await api.request("/tool-checks", {
        method: "POST",
        body: { tools: keys },
      });
      reload();
    });

  // Looked up once by itself. What was found before still counts.
  const missing = data
    ? tools.filter((t) => !known.some((one) => one.tool === t.key))
    : [];
  const asked = useRef(false);
  useEffect(() => {
    if (!missing.length || asked.current) return;
    asked.current = true;
    check(missing.map((one) => one.key));
  }, [missing.length]);

  const checking = checks.some((one) => one.state === "checking");
  useEffect(() => {
    if (!data || !checking) return;
    const timer = setInterval(reload, every);
    return () => clearInterval(timer);
  }, [!data, checking, reload]);

  const works = checks.some((one) => one.state === "works");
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
          {checks.map((one, at) => {
            const { key, name } = tools[at] as (typeof tools)[number];
            const steps = howTo(one);
            const line = lineOf(one, technical);
            const again = (
              <Button
                variant={one.state === "failed" ? "normal" : "quiet"}
                aria-label={`${one.state === "failed" ? "Try" : "Check"} ${name} again`}
                onClick={() => check([key])}
              >
                {one.state === "failed" ? "Try again" : "Check again"}
              </Button>
            );
            return (
              <SettingsRow
                key={key}
                mark={<Mark size="large" text={letters[key] ?? "AI"} />}
                label={name}
                {...(line && { text: line })}
                {...(one.state === "failed" && { tone: "bad" as const })}
                {...(one.state === "needs_sign_in" && {
                  tone: "warn" as const,
                })}
                below={
                  open === key &&
                  steps.length > 0 && (
                    <div className={styles.how}>
                      {one.why && <p className={styles.hint}>{one.why}</p>}
                      <HowTo
                        label={`${name}, step by step`}
                        steps={steps}
                        onCopy={(command) => void copy(command)}
                      />
                    </div>
                  )
                }
              >
                {one.state === "checking" ? (
                  <span role="status" className={styles.buttons}>
                    <Spinner />
                    Checking
                  </span>
                ) : one.state === "works" ? (
                  <Status plain tone="good" word="Works" />
                ) : (
                  <>
                    {steps.length > 0 && (
                      <Button
                        aria-expanded={open === key}
                        onClick={() => setOpen(open === key ? undefined : key)}
                      >
                        {one.state === "not_installed"
                          ? "How to install"
                          : one.state === "needs_sign_in"
                            ? "How to sign in"
                            : "How to allow it"}
                      </Button>
                    )}
                    {again}
                  </>
                )}
              </SettingsRow>
            );
          })}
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
        {!works && (!checking || error) && (
          <Button variant="quiet" onClick={onDone}>
            Go on without AI. No agent can work yet
          </Button>
        )}
      </div>
    </>
  );
}
