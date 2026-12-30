// One line on Home: what waits, what goes on by itself, and what was done since
// the last visit.
import type { Counts, SinceLastVisit } from "@asmodeus/contracts";
import { NoticeLink } from "@asmodeus/ui";
import { useLoaded } from "../../lib/session.ts";
import { useLastVisit } from "../../lib/visit.ts";
import { useParts } from "../../parts/context.ts";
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
