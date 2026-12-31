// The screens and the tickets of an idea, as plain rows.
import type {
  Designs,
  Document,
  Idea,
  MapRow,
  PersonShort,
  Release,
  Ticket,
} from "@asmodeus/contracts";
import { Button, Chip, EmptyState, LinkButton, Status } from "@asmodeus/ui";
import type { ReactNode } from "react";
import { useParts } from "../../../parts/context.ts";
import { stateWords } from "../../designs/rows.ts";
import { Reader } from "../../tickets/ticket/Documents.tsx";
import ticketStyles from "../../tickets/ticket/Ticket.module.css";
import { count, stateName, toneOf } from "../../tickets/words.ts";
import { resultOf, ticketsLine } from "./facts.ts";
import styles from "./Idea.module.css";

/** Said on a tab that has nothing to show yet. */
export const Nothing = (props: { title: string; text: string }) => (
  <div className={ticketStyles.overview}>
    <EmptyState {...props} />
  </div>
);

const changes = { new: "New", changed: "Changed" };

export function Screens({
  idea,
  rows,
  drawn,
  onDesign,
  designs,
  onScreen,
}: {
  idea: Idea;
  rows: MapRow[];
  /** The document that describes them, once there is one. */
  drawn: Document | undefined;
  /** Left out for those who do not see designs. */
  onDesign: (() => void) | undefined;
  /** What is drawn. Left out for those who do not see designs. */
  designs: Designs | undefined;
  onScreen: (id: string) => void;
}) {
  if (idea.screensChange === false) {
    return (
      <Nothing
        title="No screens change"
        text={`${idea.title} changes only what happens behind the screens.`}
      />
    );
  }
  if (!rows.length && !drawn) {
    return (
      <Nothing
        title="No screens yet"
        text="They come after the requirements, together with the screen map."
      />
    );
  }
  return (
    <div className={ticketStyles.overview}>
      <section>
        <div className={ticketStyles.line}>
          <h2 className={ticketStyles.heading}>
            {rows.length ? count(rows.length, "screen") : "Screens"}
          </h2>
          <span className={ticketStyles.quiet}>
            {drawn ? resultOf(drawn) : "Not drawn yet"}
          </span>
          {onDesign && (
            <span className={ticketStyles.end}>
              <Button onClick={onDesign}>Open design workspace</Button>
            </span>
          )}
        </div>
        {rows.length > 0 && (
          <ul className={ticketStyles.rows}>
            {rows.map((row) => {
              const drawnAs = designs?.items
                .filter((one) => (one.ideaId ?? one.itemId) === idea.id)
                .flatMap((one) => one.screens)
                .find((one) => one.rowId === row.id && one.screenId);
              return (
                <li key={row.id}>
                  <span className={styles.names}>
                    <strong>{row.name}</strong>
                    <br />
                    <span className={ticketStyles.quiet}>{row.why}</span>
                  </span>
                  <span className={ticketStyles.far}>
                    <Chip>{changes[row.change]}</Chip>
                    {drawnAs?.screenId ? (
                      <LinkButton
                        aria-label={`${row.name}: ${stateWords[drawnAs.state].word}`}
                        onClick={() => onScreen(drawnAs.screenId ?? "")}
                      >
                        {stateWords[drawnAs.state].word}
                      </LinkButton>
                    ) : (
                      <span className={ticketStyles.quiet}>No file yet</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {drawn && <Reader document={drawn} />}
    </div>
  );
}

export function Tickets({
  idea,
  tickets,
  people,
  releases,
  end,
}: {
  idea: Idea;
  tickets: Ticket[];
  people: PersonShort[];
  releases: Release[] | undefined;
  /** Stands below the list. */
  end?: ReactNode;
}) {
  const { me, go } = useParts();
  if (!tickets.length) {
    return <Nothing title="No tickets" text={ticketsLine(idea, tickets)} />;
  }
  return (
    <div className={ticketStyles.overview}>
      <section>
        <h2 className={ticketStyles.spoken}>Tickets</h2>
        <p className={ticketStyles.quiet}>{ticketsLine(idea, tickets)}</p>
        <ul className={ticketStyles.rows}>
          {tickets.map((one) => {
            const owner = people.find((p) => p.id === one.ownerId);
            const release = releases?.find((r) => r.id === one.releaseId);
            return (
              <li key={one.id}>
                <span className={styles.names}>
                  <LinkButton onClick={() => go(`/tickets/${one.number}`)}>
                    {one.number} {one.title}
                  </LinkButton>
                </span>
                <span className={ticketStyles.far}>
                  {!me.alone && owner && (
                    <span className={ticketStyles.quiet}>{owner.name}</span>
                  )}
                  {releases && (
                    <span className={ticketStyles.quiet}>
                      {release?.number ?? "No release yet"}
                    </span>
                  )}
                  <Status
                    tone={toneOf(one.state)}
                    word={stateName(one.state)}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      {end}
    </div>
  );
}
