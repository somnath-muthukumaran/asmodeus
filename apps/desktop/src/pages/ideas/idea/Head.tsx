import {
  type AppShort,
  type Document,
  may,
  type PersonShort,
} from "@asmodeus/contracts";
import { Chip, Path, Status } from "@asmodeus/ui";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { OwnerMenu } from "../../../parts/OwnerMenu.tsx";
import { when } from "../../../parts/time.tsx";
import { BackButton } from "../../home/BackButton.tsx";
import styles from "../../tickets/ticket/Ticket.module.css";
import { spendLine } from "../../tickets/ticket/words.ts";
import type { Item } from "../rows.ts";
import { horizons, screensWords, stateName, toneOf } from "../words.ts";

export function Head({
  item,
  app,
  people,
  map,
  reload,
}: {
  item: Item;
  app: AppShort | undefined;
  people: PersonShort[];
  /** Left out while there is none, and when nothing is built from it any more. */
  map: Document | undefined;
  reload: () => void;
}) {
  const { me, go } = useParts();
  const { outbox } = useSession();
  const { idea, yeses, gates, flags } = item;
  const spend = may(me, "costs", "view")
    ? spendLine({
        ...(idea.cost !== undefined && { spend: idea.cost }),
        ...(idea.limit !== undefined && { limit: idea.limit }),
        ...(idea.priceNotKnown && { priceNotKnown: true }),
      })
    : undefined;
  const screens = screensWords(idea.screensChange);
  const setOwner = async (ownerId: string) => {
    await outbox.change(
      `/ideas/${idea.id}`,
      { ownerId, revision: idea.revision },
      `The owner of ${idea.number}`,
    );
    reload();
  };
  const facts = [
    `opened ${when(new Date(idea.createdAt), new Date())}`,
    horizons.find((one) => one.id === idea.horizon)?.title,
    idea.goal ? `Goal: ${idea.goal}` : "no goal yet",
  ].filter(Boolean);

  return (
    <header className={styles.head}>
      <div className={styles.line}>
        <BackButton />
        <Path
          steps={[
            { label: "Ideas", onClick: () => go("/ideas") },
            { label: app?.name ?? "An app", onClick: () => go("/ideas") },
            { label: idea.number },
          ]}
        />
        <span className={styles.end}>
          <OwnerMenu
            feature="ideas"
            ownerId={idea.ownerId}
            item={idea.number}
            people={people}
            onChange={setOwner}
          />
        </span>
      </div>
      <div className={styles.line}>
        <span className={styles.number}>{idea.number}</span>
        <h1 className={styles.title} tabIndex={-1}>
          {idea.title}
        </h1>
        <Status tone={toneOf(idea.state)} word={stateName(idea.state)} />
      </div>
      <div className={styles.line}>
        {idea.screensChange !== undefined && <Chip>{screens.word}</Chip>}
        {gates > 0 && (
          <Chip>
            {yeses} of {gates} {gates === 1 ? "yes" : "yeses"}
          </Chip>
        )}
        {flags.map((flag) => (
          <Status key={flag.word} plain tone={flag.tone} word={flag.word} />
        ))}
        {map && <SameScreen id={map.id} />}
        <span className={styles.quiet}>{facts.join(" · ")}</span>
        {spend && <span className={styles.quiet}>{spend}</span>}
      </div>
    </header>
  );
}

/** Warns when another idea changes a screen of this one too. */
function SameScreen({ id }: { id: string }) {
  const { data } = useLoaded<Document>(`/documents/${id}`, [
    "document",
    "idea",
  ]);
  return data?.sameScreens ? (
    <Status plain tone="warn" word="Another change touches the same screen" />
  ) : null;
}
