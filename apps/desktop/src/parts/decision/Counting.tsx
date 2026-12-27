import type { Decision } from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useEffect, useReducer } from "react";
import styles from "./Decision.module.css";
import { isGate } from "./words.ts";

/** Whether an answer can still be taken back. */
export const counts = ({ state, effectiveAt }: Decision) =>
  (state === "done" || state === "sent_back") &&
  !!effectiveAt &&
  Date.parse(effectiveAt) > Date.now();

/** Draws again each second until the answer takes effect. */
export function useCountdown(decision: Decision) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const at = counts(decision) ? decision.effectiveAt : undefined;
  useEffect(() => {
    if (!at) return;
    const timer = setInterval(() => {
      redraw();
      if (Date.parse(at) <= Date.now()) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [at]);
}

export function Counting({
  decision,
  busy,
  onUndo,
  onStart,
}: {
  decision: Decision;
  busy: boolean;
  onUndo: () => void;
  onStart: () => void;
}) {
  const left = Math.ceil(
    (Date.parse(decision.effectiveAt ?? "") - Date.now()) / 1000,
  );
  const big = isGate(decision.kind);
  const what =
    decision.state === "sent_back"
      ? "Goes back"
      : decision.kind === "accept"
        ? "Goes into main"
        : "Starts";
  return (
    <div className={styles.line}>
      {big && (
        <span>
          {what} in {left} s
        </span>
      )}
      <Button disabled={busy} onClick={onUndo}>
        Undo
      </Button>
      {big && (
        <Button disabled={busy} onClick={onStart}>
          Start now
        </Button>
      )}
    </div>
  );
}
