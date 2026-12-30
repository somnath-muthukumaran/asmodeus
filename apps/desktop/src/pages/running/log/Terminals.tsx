// What a command that runs now is, and what the last one printed. Only to read:
// a person types after taking the run over.
import type { RunRow, RunStep } from "@asmodeus/contracts";
import { Button, PageState } from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { plainText } from "./lines.ts";
import styles from "./RunLog.module.css";

/** The command that runs at this moment, from what the agent says it does. */
export const runningCommand = (run: RunRow) =>
  run.state === "working" && run.doing?.startsWith("Runs ")
    ? run.doing.slice(5)
    : undefined;

export function Terminals({ run, steps }: { run: RunRow; steps: RunStep[] }) {
  const { done } = useParts();
  const running = runningCommand(run);
  const last = steps.findLast(
    (step) => step.kind === "command" && step.output !== undefined,
  );
  const output = last?.output === undefined ? "" : plainText(last.output);

  if (!running && !last) {
    return (
      <PageState
        kind="empty"
        title="No terminals open"
        text={
          run.state === "working"
            ? "When this agent runs a command, it shows here."
            : "This run has no command open."
        }
      />
    );
  }
  return (
    <div className={styles.terminals}>
      <p className={styles.intro}>Read only. To type, take the run over.</p>
      {running && (
        <section aria-label="Running now">
          <h2 className={styles.heading}>Running now</h2>
          <pre className={styles.command}>{plainText(running)}</pre>
          <p className={styles.intro}>
            Its output shows here when the command has ended.
          </p>
        </section>
      )}
      {last && (
        <section aria-label="Last command">
          <h2 className={styles.heading}>Last command</h2>
          <pre className={styles.command}>{plainText(last.text)}</pre>
          <Button
            variant="quiet"
            onClick={() =>
              navigator.clipboard.writeText(output).then(
                () => done("Output copied."),
                () => done("The output could not be copied."),
              )
            }
          >
            Copy
          </Button>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it */}
          <pre tabIndex={0} className={styles.output}>
            {output}
          </pre>
        </section>
      )}
    </div>
  );
}
