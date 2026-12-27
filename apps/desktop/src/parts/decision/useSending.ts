// One command at a time, and what the server said to it.
import type { CommandAnswer } from "@asmodeus/contracts";
import { useRef, useState } from "react";
import { useSession } from "../../lib/session.ts";
import { plain } from "../asking.tsx";
import type { Ctx } from "./types.ts";

export function useSending(ctx: Ctx) {
  const { outbox } = useSession();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const send = async (
    path: string,
    body: Record<string, unknown>,
    after?: () => void,
  ) => {
    // A second press finds the first one still under way.
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const answer = await outbox.command<CommandAnswer>(
        `/commands/${path}`,
        { decisionId: ctx.decision.id, ...body },
        `The answer to “${ctx.decision.question}”`,
      );
      if (answer.decision) ctx.answered(answer.decision);
      // Then somebody else was first.
      if (answer.effect === "nothing") ctx.reload();
      after?.();
    } catch (reason) {
      setError(plain(reason));
      ctx.reload();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, error, send };
}
