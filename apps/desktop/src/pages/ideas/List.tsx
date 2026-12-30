import {
  Avatar,
  RowList,
  type RowListColumn,
  type RowListRow,
  Status,
} from "@asmodeus/ui";
import type { LayoutProps } from "./Cards.tsx";
import styles from "./Ideas.module.css";
import type { Item } from "./rows.ts";
import { screensWords, stateName, toneOf } from "./words.ts";

const none = (what: string) => (
  <>
    <span aria-hidden="true">—</span>
    <span className={styles.spoken}>{what}</span>
  </>
);

function rowOf(item: Item, alone: boolean): RowListRow {
  const { idea, flags, owner, yeses, gates, tickets } = item;
  const screens = screensWords(idea.screensChange);
  return {
    id: idea.number,
    number: idea.number,
    title: idea.title,
    flags,
    ...(idea.state === "new" && idea.problem && { note: idea.problem }),
    cells: [
      <Status
        key="stage"
        tone={toneOf(idea.state)}
        word={stateName(idea.state)}
      />,
      <span key="screens" className={styles.chip} title={screens.title}>
        {screens.word}
      </span>,
      <span
        key="yeses"
        className={gates > 0 && yeses === gates ? styles.good : styles.number}
      >
        {gates > 0 ? `${yeses} of ${gates}` : none("No yeses yet")}
      </span>,
      <span key="tickets">{tickets ?? none("No tickets yet")}</span>,
      ...(alone ? [] : [owner && <Avatar key="owner" name={owner.name} />]),
    ],
  };
}

export function List({ groups, alone, onOpen }: LayoutProps) {
  const columns: RowListColumn[] = [
    { header: "Stage", width: "9.5rem" },
    { header: "Screens", width: "7.5rem" },
    { header: "Yeses", width: "4.5rem", align: "end" },
    { header: "Tickets", width: "minmax(8rem, 0.5fr)" },
    ...(alone
      ? []
      : [{ header: "Owner", width: "3rem", align: "end" as const }]),
  ];
  return (
    <RowList
      label="Ideas"
      titleHeader="Idea"
      columns={columns}
      onOpen={(number) => {
        const item = groups
          .flatMap((group) => group.items)
          .find((one) => one.idea.number === number);
        if (item) onOpen(item);
      }}
      groups={groups.map(({ items, ...group }) => ({
        ...group,
        rows: items.map((item) => rowOf(item, alone)),
      }))}
    />
  );
}
