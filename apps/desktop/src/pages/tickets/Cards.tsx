import type { AppShort, TicketState } from "@asmodeus/contracts";
import {
  Board,
  type BoardCardData,
  Button,
  Flag,
  Icon,
  lettersOf,
} from "@asmodeus/ui";
import type { LayoutProps } from "./List.tsx";
import type { Item } from "./rows.ts";
import styles from "./Tickets.module.css";
import { columns, stateName, toneOf } from "./words.ts";

function cardOf(
  item: Item,
  lane: string | undefined,
  appOf: (id: string) => AppShort | undefined,
  alone: boolean,
): BoardCardData {
  const { ticket, progress, owner, line, more } = item;
  const app = appOf(ticket.appId);
  const tasks = (progress?.parts ?? []).reduce((n, p) => n + p.tasks, 0);
  const done = (progress?.parts ?? []).reduce((n, p) => n + p.done, 0);
  return {
    id: ticket.number,
    number: ticket.number,
    ...(ticket.kind === "bug" && {
      mark: <Icon name="bug" label="Bug" className={styles.bug} />,
    }),
    ...(app && { tag: lettersOf(app.name), tagName: app.name }),
    title: ticket.title,
    line,
    ...(lane && { lane }),
    ...(tasks > 0 && {
      progress: {
        label: "Tasks",
        value: done,
        max: tasks,
        valueText: `${done}/${tasks}`,
      },
    }),
    ...(!alone && owner && { avatar: { name: owner.name } }),
    ...(more.length > 0 && {
      actions: (
        <span>
          <Flag
            tone="neutral"
            word={`+${more.length}`}
            title={more.join(" · ")}
          />
          <span className={styles.spoken}>{more.join(", ")}</span>
        </span>
      ),
    }),
  };
}

export function Cards({
  groups,
  alone,
  onOpen,
  go,
  appOf,
}: LayoutProps & { appOf: (id: string) => AppShort | undefined }) {
  const laned = groups.some((group) => group.title);
  const byState = new Map<TicketState, BoardCardData[]>();
  for (const group of groups) {
    for (const item of group.items) {
      const card = cardOf(item, laned ? group.id : undefined, appOf, alone);
      const list = byState.get(item.ticket.state);
      if (list) list.push(card);
      else byState.set(item.ticket.state, [card]);
    }
  }
  // Cancelled tickets have a column only while the filter asks for them.
  const shown = byState.has("cancelled")
    ? [...columns, { state: "cancelled" as const, tone: toneOf("cancelled") }]
    : columns;

  return (
    <Board
      // A board keeps which lanes are folded, from how they were at first.
      key={`${groups[0]?.id.split(":")[0]}:${groups.some((g) => g.folded)}`}
      label="Tickets"
      onOpen={onOpen}
      columns={shown.map(({ state, tone }) => ({
        id: state,
        title: stateName(state),
        tone,
        empty: "Nothing here",
        cards: byState.get(state) ?? [],
      }))}
      {...(laned && {
        lanes: groups.map(({ id, title = "", line, flags, link, folded }) => ({
          id,
          title,
          ...(folded && { folded }),
          ...(line && { line }),
          flags,
          ...(link && {
            action: (
              <Button aria-label={link.name} onClick={() => go(link.to)}>
                {link.label}
              </Button>
            ),
          }),
        })),
      })}
    />
  );
}
