// The text while an agent writes it: what is finished can be read, and the
// section it is on is named.
import type { StageDraft } from "@asmodeus/contracts";
import { Button, Spinner, Status, Written } from "@asmodeus/ui";
import type { ReactNode } from "react";
import styles from "./Requirements.module.css";
import { plainLine } from "./text.ts";

export function Drafting({
  draft,
  version,
  state,
  reason,
  end,
  onStop,
  onResume,
}: {
  draft: StageDraft;
  /** The version that this will be. */
  version: number;
  state: "writing" | "stopped" | "failed";
  /** What to do about it, when it failed. */
  reason?: string | undefined;
  /** Another way to look at it. */
  end?: ReactNode;
  onStop?: (() => void) | undefined;
  onResume?: (() => void) | undefined;
}) {
  const section = draft.section && plainLine(draft.section);
  const word = {
    writing: "Being written",
    stopped: "Stopped",
    failed: "The agent stopped",
  }[state];
  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <strong>v{version}</strong>
        <Status
          tone={
            state === "writing"
              ? "info"
              : state === "failed"
                ? "bad"
                : "neutral"
          }
          word={word}
        />
        <span className={styles.end}>
          {end}
          {state === "writing" && onStop && (
            <Button onClick={onStop}>Stop writing</Button>
          )}
          {state === "stopped" && onResume && (
            <Button variant="main" onClick={onResume}>
              Go on writing
            </Button>
          )}
        </span>
      </div>
      <article aria-label="Requirements" className={styles.text}>
        {draft.text && (
          <div className={styles.section}>
            <Written text={draft.text} />
          </div>
        )}
        <section
          className={styles.section}
          aria-label={section || "The next section"}
        >
          {section && (
            <div className={styles.head}>
              <h3>{section}</h3>
            </div>
          )}
          {/* Heard once for each section, not for each word. */}
          <p className={styles.now} role="status">
            {state === "writing" && <Spinner />}
            {state === "writing"
              ? section
                ? `The agent writes “${section}” now.`
                : draft.text
                  ? "The agent looks through what it wrote."
                  : "The agent begins to write."
              : state === "failed"
                ? `${reason ?? "The agent broke off in this section."} Everything it finished is kept.`
                : "Stopped in this section. The finished ones stay, and the agent goes on from here."}
          </p>
        </section>
      </article>
      <div className={styles.foot}>
        <span>
          Finished sections can be read already. Comments and changes are
          possible when it is all there.
        </span>
      </div>
    </div>
  );
}
