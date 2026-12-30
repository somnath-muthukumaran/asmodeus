import {
  type AppShort,
  type CheckCount,
  type Idea,
  may,
  type PersonShort,
  type Release,
  type Ticket,
} from "@asmodeus/contracts";
import { LinkButton, PartPill, Path, Status } from "@asmodeus/ui";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { OwnerMenu } from "../../../parts/OwnerMenu.tsx";
import { useTechnical } from "../../../parts/technical.tsx";
import { BackButton } from "../../home/BackButton.tsx";
import { partName, stateName, toneOf } from "../words.ts";
import { Flags } from "./Flags.tsx";
import type { Part, Target, TicketFlag } from "./facts.ts";
import styles from "./Ticket.module.css";
import { checksLine, spendLine } from "./words.ts";

export function Head({
  ticket,
  app,
  release,
  idea,
  people,
  parts,
  checks,
  flags,
  onFlag,
  reload,
}: {
  ticket: Ticket;
  app: AppShort | undefined;
  release: Release | undefined;
  idea: Idea | undefined;
  people: PersonShort[];
  parts: Part[];
  checks: CheckCount | undefined;
  flags: TicketFlag[];
  onFlag: (to: Target) => void;
  reload: () => void;
}) {
  const { me, go } = useParts();
  const { outbox } = useSession();
  const [technical] = useTechnical();
  const spend = may(me, "costs", "view") ? spendLine(ticket) : undefined;
  const setOwner = async (ownerId: string) => {
    await outbox.change(
      `/tickets/${ticket.id}`,
      { ownerId, revision: ticket.revision },
      `The owner of ${ticket.number}`,
    );
    reload();
  };

  return (
    <header className={styles.head}>
      <div className={styles.line}>
        <BackButton />
        <Path
          steps={[
            { label: "Tickets", onClick: () => go("/tickets") },
            { label: app?.name ?? "An app", onClick: () => go("/tickets") },
            ...(release
              ? [
                  {
                    label: `${release.number} · ${release.name}`,
                    onClick: () => go(`/releases/${release.number}`),
                  },
                ]
              : []),
            { label: ticket.number },
          ]}
        />
        <span className={styles.end}>
          {idea && (
            <LinkButton onClick={() => go(`/ideas/${idea.number}`)}>
              From {idea.number} · {idea.title}
            </LinkButton>
          )}
          <OwnerMenu
            feature="tickets"
            ownerId={ticket.ownerId}
            item={ticket.number}
            people={people}
            onChange={setOwner}
          />
        </span>
      </div>
      <div className={styles.line}>
        <span className={styles.number}>{ticket.number}</span>
        <h1 className={styles.title} tabIndex={-1}>
          {ticket.title}
        </h1>
        <Status tone={toneOf(ticket.state)} word={stateName(ticket.state)} />
      </div>
      <div className={styles.line}>
        <Flags flags={flags} onFlag={onFlag} />
        {parts.map((part) => (
          <PartPill
            key={part.part}
            name={partName(part.part, technical)}
            done={part.done}
            total={part.tasks}
            state={part.flag}
            busy={part.runs.some((run) => run.state === "working")}
          />
        ))}
        {!!checks?.total && (
          <span className={styles.quiet}>{checksLine(checks)}</span>
        )}
        {spend && <span className={styles.quiet}>{spend}</span>}
      </div>
    </header>
  );
}
