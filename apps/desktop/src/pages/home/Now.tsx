// One line on Home: what waits, what goes on by itself, and what was done since
// the last visit. Under it the most urgent decision.
import type { Counts, Inbox, SinceLastVisit } from "@asmodeus/contracts";
import { EntryCards, NoticeLink } from "@asmodeus/ui";
import { useLoaded } from "../../lib/session.ts";
import { useLastVisit } from "../../lib/visit.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { useTechnical } from "../../parts/technical.tsx";
import { cardOf } from "../inbox/cards.ts";
import { groupNames, groupsOf, inboxKinds, rowsOf } from "../inbox/rows.ts";
import styles from "./Home.module.css";
import { nothing, sinceWords, waiting, working } from "./words.ts";

export function Now() {
  const { me, go } = useParts();
  const { data } = useLoaded<Counts>("/counts", [
    "decision",
    "job",
    "stage_run",
  ]);
  const from = useLastVisit(me.person.id);
  // Before the numbers are there, nothing is said about them.
  if (typeof data?.decisions !== "number") return null;
  const { decisions, agents } = data;
  return (
    <div className={styles.now}>
      {decisions > 0 && (
        <NoticeLink onPress={() => go("/inbox")}>
          {waiting(decisions)}
        </NoticeLink>
      )}
      <p>
        {[
          agents > 0 && working(agents),
          !decisions && !agents && nothing,
          !decisions && agents > 0 && "Nothing waits for you",
        ]
          .filter(Boolean)
          .join(" · ")}
        {from && <Since from={from} first={decisions > 0 && !agents} />}
      </p>
    </div>
  );
}

function Since({ from, first }: { from: string; first: boolean }) {
  const { data } = useLoaded<SinceLastVisit>(
    `/last-visit?from=${encodeURIComponent(from)}`,
    ["ticket", "idea", "job"],
  );
  const said = typeof data?.done === "number" ? sinceWords(data) : "";
  return said ? `${first ? "" : " · "}${said}` : null;
}

/** The decision that stands first in Inbox. */
export function Urgent() {
  const { me, go } = useParts();
  const { apps } = useApps();
  const [technical] = useTechnical();
  const { data } = useLoaded<Inbox>("/inbox", [...inboxKinds]);
  const now = Date.now();
  const id = me.person.id;
  const [group] = groupsOf(
    rowsOf(data, now),
    { me: id, team: false },
    "waiting",
  );
  const [entry] = group?.entries ?? [];
  const [row] = entry?.rows ?? [];
  if (!entry || !row || (entry.group !== "stopped" && entry.group !== "you")) {
    return null;
  }
  const card = cardOf(
    // Only the first of an item, so that its reason stands here.
    { ...entry, rows: [row] },
    {
      me: id,
      alone: me.alone,
      people: [],
      appOf: (app) => apps.find((one) => one.id === app),
      technical,
      now,
    },
  );
  return (
    <div className={styles.urgent}>
      <EntryCards
        label="Most urgent"
        groups={[
          {
            id: entry.group,
            ...groupNames[entry.group],
            uncounted: true,
            cards: [card],
          },
        ]}
        onOpen={() => go(`/inbox?item=${encodeURIComponent(entry.item.id)}`)}
      />
    </div>
  );
}
