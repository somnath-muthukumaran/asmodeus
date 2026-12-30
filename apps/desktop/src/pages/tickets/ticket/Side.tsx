import type {
  AppShort,
  InboxCard,
  RunRow,
  Ticket,
  TicketEntry,
} from "@asmodeus/contracts";
import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  Flag,
  LinkButton,
  Status,
  Written,
} from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { Time } from "../../../parts/time.tsx";
import { decisionName, partName, stateName, toneOf } from "../words.ts";
import {
  linkedOf,
  openCards,
  type Part,
  peopleOf,
  type Target,
} from "./facts.ts";
import styles from "./Ticket.module.css";
import { eventText, type Names } from "./words.ts";

export function Side({
  ticket,
  tickets,
  appOf,
  parts,
  runs,
  entries,
  cards,
  names,
  onFlag,
}: {
  ticket: Ticket;
  tickets: Ticket[];
  appOf: (id: string) => AppShort | undefined;
  parts: Part[];
  runs: RunRow[];
  entries: TicketEntry[];
  cards: InboxCard[];
  names: Names;
  onFlag: (to: Target) => void;
}) {
  const { go } = useParts();
  const [technical] = useTechnical();
  const open = openCards(cards);
  const mine = open.filter((c) => c.waitsForIds.includes(names.me));
  const others = open.filter((c) => !mine.includes(c));
  const linked = linkedOf(ticket, tickets, appOf);
  const events = entries.flatMap((e) =>
    e.event ? [{ at: e.at, event: e.event }] : [],
  );

  const decisions = (heading: string, list: InboxCard[]) =>
    list.length > 0 && (
      <BesideBlock heading={heading}>
        {list.map(({ decision }) => (
          <BesideRow
            key={decision.id}
            card
            title={
              <LinkButton onClick={() => onFlag({ card: decision.id })}>
                <Written inline text={decision.question} />
              </LinkButton>
            }
            note={decisionName(decision.kind)}
          />
        ))}
      </BesideBlock>
    );

  return (
    <div className={styles.side}>
      <Beside label="About this ticket">
        <BesideBlock
          heading="Status by part"
          empty={parts.length ? undefined : "No parts yet."}
        >
          {parts.map((part) => (
            <BesideRow
              key={part.part}
              start={null}
              title={partName(part.part, technical)}
              end={
                <span className={styles.line}>
                  <Flag {...part.flag} />
                  {part.done}/{part.tasks}
                </span>
              }
            />
          ))}
        </BesideBlock>
        {decisions("Needs you", mine)}
        {decisions("Open decisions", others)}
        <BesideBlock
          heading="Linked tickets"
          empty={linked.length ? undefined : "No linked tickets."}
        >
          {linked.flatMap((app) =>
            app.links.map(({ relation, ticket: other }) => (
              <BesideRow
                key={`${relation} ${other.id}`}
                card
                title={
                  <LinkButton onClick={() => go(`/tickets/${other.number}`)}>
                    {other.number} {other.title}
                  </LinkButton>
                }
                note={
                  <>
                    {relation} · {app.name}
                    {app.here && " · this app"}
                    <br />
                    <Status
                      plain
                      tone={toneOf(other.state)}
                      word={stateName(other.state)}
                    />
                  </>
                }
              />
            )),
          )}
        </BesideBlock>
        {!names.alone && (
          <BesideBlock heading="People">
            {peopleOf(ticket, entries, runs, names.people).map(
              ({ person, note }) => (
                <BesideRow
                  key={person.id}
                  start={<Avatar name={person.name} />}
                  title={person.name}
                  note={note}
                />
              ),
            )}
          </BesideBlock>
        )}
        <BesideBlock
          heading="Recent"
          empty={events.length ? undefined : "Nothing happened yet."}
        >
          {events
            .slice(-5)
            .reverse()
            .map(({ at, event }, index) => (
              <BesideRow
                key={`${at} ${index}`}
                title={eventText(event, names)}
                note={<Time at={at} />}
              />
            ))}
        </BesideBlock>
      </Beside>
    </div>
  );
}
