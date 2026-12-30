import type { Idea, ItemEntry, PersonShort } from "@asmodeus/contracts";
import { may } from "@asmodeus/contracts";
import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  LinkButton,
} from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { Time } from "../../../parts/time.tsx";
import styles from "../../tickets/ticket/Ticket.module.css";
import { eventText, type Names } from "../../tickets/ticket/words.ts";
import { count, limit, spent } from "../../tickets/words.ts";
import type { Stage, Tab } from "./facts.ts";
import own from "./Idea.module.css";
import { Mark } from "./Mark.tsx";

export function Side({
  idea,
  stages,
  needs,
  people,
  entries,
  names,
  onTab,
  onDecide,
}: {
  idea: Idea;
  stages: Stage[];
  /** How many decisions wait for this person. */
  needs: number;
  people: { person: PersonShort; note: string }[];
  entries: ItemEntry[];
  names: Names;
  onTab: (tab: Tab) => void;
  onDecide: () => void;
}) {
  const { me } = useParts();
  const events = entries.flatMap((e) =>
    e.event ? [{ at: e.at, event: e.event }] : [],
  );
  return (
    <div className={styles.side}>
      <Beside label="About this idea">
        <BesideBlock heading="Stages">
          {stages.map((stage) => (
            <BesideRow
              key={stage.key}
              start={<Mark state={stage.state} />}
              title={
                stage.state === "off" ? (
                  stage.name
                ) : (
                  <LinkButton onClick={() => onTab(stage.tab)}>
                    {stage.name}
                  </LinkButton>
                )
              }
              note={
                <span className={stage.waits ? own.waits : undefined}>
                  {stage.line}
                </span>
              }
            />
          ))}
        </BesideBlock>
        {needs > 0 && (
          <BesideBlock heading="Needs you">
            <BesideRow
              card
              title={
                <LinkButton onClick={onDecide}>
                  {count(needs, "decision waits", "decisions wait")} for you
                </LinkButton>
              }
              note="In the conversation and on Overview"
            />
          </BesideBlock>
        )}
        {!names.alone && (
          <BesideBlock heading="People">
            {people.map(({ person, note }) => (
              <BesideRow
                key={person.id}
                start={<Avatar name={person.name} />}
                title={person.name}
                note={note}
              />
            ))}
          </BesideBlock>
        )}
        {may(me, "costs", "view") && (
          <BesideBlock heading="Spend">
            <BesideRow
              title={
                idea.cost !== undefined
                  ? `${spent(idea.cost)} so far`
                  : idea.priceNotKnown
                    ? "Price not known"
                    : "Nothing yet"
              }
              note={
                <>
                  {idea.limit === undefined
                    ? "No limit accepted yet"
                    : `Limit ${limit(idea.limit)}`}
                  {idea.cost !== undefined &&
                    idea.priceNotKnown &&
                    " · some work has no known price"}
                </>
              }
            />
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
