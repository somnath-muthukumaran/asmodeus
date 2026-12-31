// What an idea becomes: its tickets in the order they can start, their price,
// and what of the requirements and the screens each of them does.
import {
  type AppShort,
  type CostEstimate,
  type Document,
  type Idea,
  type InboxCard,
  levelOf,
  type MapRow,
  type PersonShort,
  type Ticket,
} from "@asmodeus/contracts";
import { Button, CoverGrid, RowList, SidePanel, Status } from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { counts } from "../../../parts/decision/Counting.tsx";
import { Decision } from "../../../parts/decision/Decision.tsx";
import { dollars, range } from "../../../parts/decision/money.ts";
import { rightsOf } from "../../../parts/decision/rights.ts";
import { whoDecides } from "../../inbox/words.ts";
import ticketStyles from "../../tickets/ticket/Ticket.module.css";
import { count, listed } from "../../tickets/words.ts";
import { coverageOf, groupsOf, pointsOf } from "./rows.ts";
import styles from "./Split.module.css";

export function Split({
  idea,
  tickets,
  documents,
  screens,
  app,
  card,
  people,
  at,
}: {
  idea: Idea;
  tickets: Ticket[];
  documents: Document[];
  screens: MapRow[];
  app: AppShort | undefined;
  /** The decision about it: open, or one that can still be taken back. */
  card: InboxCard | undefined;
  people: PersonShort[];
  /** What happens to it now, such as "An agent works on it". */
  at: string | undefined;
}) {
  const { me, go } = useParts();
  const [opened, setOpened] = useState<string>();
  const points = pointsOf(documents);
  const coverage = coverageOf(points, screens, tickets);
  const answered = !!card && counts(card.decision);
  const may = card && rightsOf(card, card.decision, me, []);
  const groups = groupsOf(tickets, screens, app?.repositories ?? []);
  const priced = tickets.some((one) => one.range);
  const state = answered
    ? "The answer is in. It counts in a moment."
    : card
      ? whoDecides({ card }, { me: me.person.id, alone: me.alone, people }) ||
        "Waits for your yes"
      : (at ?? "Proposed");

  return (
    <div className={ticketStyles.overview}>
      <div className={styles.top}>
        <span className={styles.about}>
          <h2 className={ticketStyles.heading}>Split into tickets</h2>
          <span>
            {[
              count(tickets.length, "ticket"),
              coverage.rows.length > 0 &&
                !coverage.open.length &&
                `all ${coverage.rows.length} points and screens covered`,
            ]
              .filter(Boolean)
              .join(" · ")}
            {levelOf(me, "costs") !== "off" && <Price idea={idea} />}
          </span>
          <span className={ticketStyles.quiet}>{state}</span>
        </span>
        {card && (answered || may?.may || may?.standAs) && (
          <Button
            variant={answered ? "normal" : "main"}
            onClick={() => setOpened(card.decision.id)}
          >
            {answered ? "Open the decision" : "Decide"}
          </Button>
        )}
      </div>
      {coverage.open.length > 0 && (
        <p className={styles.open}>
          <Status tone="bad" word="Not covered" />
          <span>
            Nothing builds {listed(coverage.open.map((one) => `“${one.name}”`))}
            .
          </span>
        </p>
      )}
      <RowList
        label="The tickets"
        titleHeader="Ticket"
        columns={[
          { header: "Size", width: "5rem" },
          ...(priced
            ? [{ header: "Price", width: "7rem", align: "end" as const }]
            : []),
        ]}
        groups={groups}
        onOpen={(id) => {
          const one = tickets.find((t) => t.id === id);
          if (one) go(`/tickets/${one.number}`);
        }}
      />
      <Coverage {...coverage} />
      {card && (
        <SidePanel
          open={opened === card.decision.id}
          onOpenChange={(now) => setOpened(now ? card.decision.id : undefined)}
          title="Plan and price"
        >
          <Decision card={card} now={Date.now()} />
        </SidePanel>
      )}
    </div>
  );
}

/** Which ticket does which point and which screen. */
export function Coverage({
  rows,
  items,
}: Pick<ReturnType<typeof coverageOf>, "rows" | "items">) {
  if (!rows.length) return null;
  return (
    <section>
      <h2 className={ticketStyles.heading}>What the tickets cover</h2>
      <CoverGrid
        label="Which ticket covers what"
        pointsHeader="Point or screen"
        points={rows}
        items={items}
        uncoveredWord="No ticket"
        idleWord="Covers no point"
      />
    </section>
  );
}

function Price({ idea }: { idea: Idea }) {
  const { data } = useLoaded<CostEstimate>(
    `/costs/estimate?itemKind=idea&itemId=${idea.id}`,
    ["decision", "idea", "ticket", "job"],
  );
  if (!data?.range || data.range.high <= 0) return null;
  return (
    <>
      {" "}
      · {range(data.range.low, data.range.high)}
      {idea.limit !== undefined && `, at most ${dollars(idea.limit)}`}
    </>
  );
}
