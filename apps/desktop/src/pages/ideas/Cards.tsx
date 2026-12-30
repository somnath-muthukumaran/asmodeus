import type { AppShort } from "@asmodeus/contracts";
import {
  Board,
  type BoardCardData,
  Button,
  Flag,
  lettersOf,
} from "@asmodeus/ui";
import { Actions, Want } from "./Actions.tsx";
import type { Commands } from "./commands.tsx";
import styles from "./Ideas.module.css";
import type { Group, Item } from "./rows.ts";
import { columns } from "./words.ts";

export type LayoutProps = {
  groups: Group[];
  alone: boolean;
  commands: Commands;
  onOpen: (item: Item) => void;
  /** Takes to the tickets of an idea. Left out for who does not see them. */
  onTickets?: ((item: Item) => void) | undefined;
};

/** The three columns of those who see an idea only when it has tickets. */
const early = columns.filter((c) => c.id !== "new" && c.id !== "in_build");
const short = [
  columns.find((c) => c.id === "new"),
  {
    id: "preparing",
    title: "Being prepared",
    tone: "neutral" as const,
    states: early.flatMap((c) => c.states),
  },
  columns.find((c) => c.id === "in_build"),
].filter((c) => c !== undefined);

export function Cards({
  groups,
  alone,
  commands,
  onOpen,
  onTickets,
  appOf,
  early: seesEarly,
  preparing,
}: LayoutProps & {
  appOf: (id: string) => AppShort | undefined;
  /** Whether the person sees ideas before they are split. */
  early: boolean;
  /** How many there are that they do not see. */
  preparing: number;
}) {
  const items = groups.flatMap((group) => group.items);
  const laned = groups.some((group) => group.title);
  const lanes = new Map(
    groups.flatMap((group) =>
      group.items.map((item) => [item.idea.id, group.id]),
    ),
  );
  const cardOf = (item: Item): BoardCardData => {
    const { idea, owner, line, more, yeses, gates } = item;
    const app = appOf(idea.appId);
    const lane = laned && lanes.get(idea.id);
    return {
      id: idea.number,
      number: idea.number,
      ...(app && { tag: lettersOf(app.name), tagName: app.name }),
      title: idea.title,
      line,
      ...(lane && { lane }),
      ...(gates > 0 && {
        progress: {
          label: "Yeses",
          value: yeses,
          max: gates,
          valueText: `${yeses} of ${gates}`,
        },
      }),
      ...(!alone && owner && { avatar: { name: owner.name } }),
      ...((idea.state === "new" ||
        more.length > 0 ||
        (item.tickets && onTickets)) && {
        actions: (
          <>
            {more.length > 0 && (
              <span>
                <Flag
                  tone="neutral"
                  word={`+${more.length}`}
                  title={more.join(" · ")}
                />
                <span className={styles.spoken}>{more.join(", ")}</span>
              </span>
            )}
            {idea.state === "new" && (
              <>
                {!alone && <Want idea={idea} commands={commands} small />}
                <Actions idea={idea} commands={commands} small />
              </>
            )}
            {onTickets &&
              (idea.state === "in_build" || idea.state === "done") &&
              item.tickets && (
                <Button
                  className={`${styles.end} ${styles.small}`}
                  aria-label={`Open the tickets of ${idea.title}`}
                  onClick={() => onTickets(item)}
                >
                  Open in Tickets
                </Button>
              )}
          </>
        ),
      }),
    };
  };

  return (
    <Board
      key={groups[0]?.id.split(":")[0]}
      label="Ideas"
      onOpen={(number) => {
        const item = items.find((one) => one.idea.number === number);
        if (item) onOpen(item);
      }}
      columns={(seesEarly ? columns : short).map(
        ({ id, title, tone, states }) => ({
          id,
          title,
          tone,
          ...(id === "preparing" && { more: preparing }),
          empty:
            id === "preparing" && preparing
              ? "You see an idea when its tickets are ready."
              : "Nothing here",
          cards: items
            .filter((item) => states.includes(item.idea.state))
            .map(cardOf),
        }),
      )}
      {...(laned && {
        lanes: groups.map(({ id, title = "", line, flags }) => ({
          id,
          title,
          ...(line && { line }),
          flags,
        })),
      })}
    />
  );
}
