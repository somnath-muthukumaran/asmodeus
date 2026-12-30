// One press, one request. A second press waits for the answer of the first.
import { useRef, useState } from "react";
import { useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";

/** Said while a press waits for the connection. */
export const later = "This is sent as soon as the connection is back.";

export function useRun() {
  const { connection } = useSession();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const run = async (send: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setRefused(undefined);
    try {
      await send();
    } catch (reason) {
      setRefused(plain(reason));
    }
    running.current = false;
    setBusy(false);
  };
  return {
    busy,
    refused,
    waits: busy && connection.wait !== undefined,
    run: (send: () => Promise<void>) => void run(send),
  };
}
