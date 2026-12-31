// One coding tool on the computer of the person: whether it works, and what to do
// when it does not.
import {
  Button,
  HowTo,
  Mark,
  SettingsRow,
  Spinner,
  Status,
} from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../context.ts";
import { useTechnical } from "../technical.tsx";
import styles from "./ToolRow.module.css";
import type { KnownCheck } from "./useToolChecks.ts";
import { howTo, lineOf, tools } from "./words.ts";

const letters: Record<string, string> = {
  claude: "CC",
  codex: "CX",
  opencode: "OC",
};

export const toolLetters = (key: string) => letters[key] ?? "AI";

export function ToolRow({
  check: one,
  again = false,
  onCheck,
}: {
  check: KnownCheck;
  /** Also offers a check when it works. */
  again?: boolean;
  onCheck: () => void;
}) {
  const { done } = useParts();
  const [technical] = useTechnical();
  const [open, setOpen] = useState(false);
  const name = tools.find((t) => t.key === one.tool)?.name ?? one.tool;
  const steps = howTo(one);
  const line = lineOf(one, technical);
  const copy = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      done("Copied. Paste it into Terminal.");
    } catch {
      done("Could not copy.");
    }
  };
  const [word, variant] =
    one.state === "failed"
      ? (["Try again", "normal"] as const)
      : one.state === "unknown"
        ? (["Check", "normal"] as const)
        : (["Check again", "quiet"] as const);
  const button = (
    <Button
      variant={variant}
      aria-label={word.replace(/^(Try|Check)/, `$1 ${name}`)}
      onClick={onCheck}
    >
      {word}
    </Button>
  );
  return (
    <SettingsRow
      mark={<Mark size="large" text={toolLetters(one.tool)} />}
      label={name}
      {...(line && { text: line })}
      {...(one.state === "failed" && { tone: "bad" as const })}
      {...(one.state === "needs_sign_in" && { tone: "warn" as const })}
      below={
        open &&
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
        <>
          <Status plain tone="good" word="Works" />
          {again && button}
        </>
      ) : (
        <>
          {steps.length > 0 && (
            <Button aria-expanded={open} onClick={() => setOpen(!open)}>
              {one.state === "not_installed"
                ? "How to install"
                : one.state === "needs_sign_in"
                  ? "How to sign in"
                  : "How to allow it"}
            </Button>
          )}
          {button}
        </>
      )}
    </SettingsRow>
  );
}
