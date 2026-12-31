// Desktop messages for what starts to wait while the app is not in front.
import type { Inbox } from "@asmodeus/contracts";
import { useEffect, useRef } from "react";
import { usePrefs } from "../../app/prefs.ts";
import { useLoaded } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { notify } from "../../shell/index.ts";
import { inboxKinds, type Row, rowsOf, waitsFor } from "./rows.ts";
import { decisionName, newsWords } from "./words.ts";

const keyOf = (row: Row) =>
  row.type === "decision"
    ? row.card.decision.id
    : `${row.news.kind}:${row.item.id}:${row.news.at}`;

export function useInboxMessages() {
  const { me } = useParts();
  const { data } = useLoaded<Inbox>("/inbox", [...inboxKinds]);
  const [prefs] = usePrefs(me.person.id);
  const choice = prefs.desktop ?? "decisions";
  const seen = useRef<Set<string>>(undefined);

  // Only new data brings messages, so a change of the choice does not.
  useEffect(() => {
    if (!data?.cards) return;
    const known = seen.current;
    const next = known ?? new Set<string>();
    seen.current = next;
    const front = !document.hidden && document.hasFocus();
    for (const row of rowsOf(data, Date.now())) {
      const card = row.type === "decision";
      // Somebody waits for these.
      const asked =
        row.type === "news" &&
        [
          "asked",
          "sign_in",
          "agent_asked",
          "costs_asked",
          "page_asked",
        ].includes(row.news.kind);
      const wanted = card
        ? waitsFor(row, me.person.id)
        : asked || me.alone || row.item.ownerId === me.person.id;
      if (!wanted || next.has(keyOf(row))) continue;
      next.add(keyOf(row));
      // What was there at the start is not news.
      if (!known || front || choice === "none") continue;
      if (!card && !asked && choice !== "all") continue;
      void notify({
        title: card ? decisionName(row) : newsWords(row).kind,
        text: card ? row.card.decision.question : row.item.title,
        path: `/inbox?item=${encodeURIComponent(row.item.id)}`,
      });
    }
  }, [data]);
}
