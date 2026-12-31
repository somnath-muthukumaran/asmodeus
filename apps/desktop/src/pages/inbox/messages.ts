// Desktop messages for what is new while the app is not in front. The server
// knows what a person was told, so that no computer says it again.
import type { NoticesTaken } from "@asmodeus/contracts";
import { useEffect, useRef } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { inApp, notify } from "../../shell/index.ts";
import { inboxKinds } from "./rows.ts";

/** Not everything that is new comes with a change of the Inbox. */
const every = 5 * 60_000;

export function useInboxMessages() {
  const { api } = useSession();
  const { data } = useLoaded("/inbox", [...inboxKinds]);
  const ask = useRef<() => void>(undefined);

  useEffect(() => {
    if (!inApp()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    let busy = false;
    let again = false;
    const take = async () => {
      clearTimeout(timer);
      again = busy;
      if (busy) return;
      busy = true;
      let wait = every;
      try {
        const front = !document.hidden && document.hasFocus();
        const { notice, againAt } = await api.request<NoticesTaken>(
          "/notices/take",
          { method: "POST", body: { front } },
        );
        if (notice) void notify(notice);
        if (againAt) {
          const until = new Date(againAt).getTime() - Date.now();
          wait = Math.min(every, Math.max(1000, until));
        }
      } catch {
        // Without a connection it is asked again later.
      }
      busy = false;
      // Something came while the server answered.
      if (!ended) timer = setTimeout(take, again ? 0 : wait);
    };
    ask.current = () => void take();
    return () => {
      ended = true;
      ask.current = undefined;
      clearTimeout(timer);
    };
  }, [api]);

  useEffect(() => ask.current?.(), [data]);
}
