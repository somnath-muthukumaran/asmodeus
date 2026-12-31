import { type KeyboardEvent, type ReactNode, useState } from "react";
import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import { Menu } from "../../menu/Menu.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./LevelTable.module.css";

export type Level = {
  value: string;
  label: string;
  note?: string;
  /** How much it allows. It gives the box its look. */
  strength: "none" | "some" | "full";
};

export type LevelTableRow = {
  id: string;
  name: string;
  note?: string;
  /** What each box offers. Only on and off are switched, more is a menu. */
  levels: readonly Level[];
  /** One for each column. */
  cells: {
    value: string;
    /** It differs from what it is by default. */
    changed?: boolean;
    disabled?: boolean;
  }[];
};

export type LevelTableProps = {
  /** Read out as the name of the table. */
  label: string;
  titleHeader: string;
  columns: { id: string; name: string; note?: string; action?: ReactNode }[];
  groups: {
    id: string;
    title: string;
    note?: string;
    action?: ReactNode;
    rows: LevelTableRow[];
  }[];
  onChange: (row: string, column: string, value: string) => void;
};

const steps: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/** A box for each row and column. The arrows go from box to box. */
export function LevelTable({
  label,
  titleHeader,
  columns,
  groups,
  onChange,
}: LevelTableProps) {
  const rows = groups.flatMap((group) => group.rows);
  const open = rows.flatMap((row) =>
    row.cells.flatMap((cell, i) =>
      cell.disabled ? [] : [`${row.id} ${columns[i]?.id}`],
    ),
  );
  const [last, setLast] = useState<string>();
  // Only one box is a stop for the Tab key.
  const stop = last && open.includes(last) ? last : open[0];

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const from = (event.target as HTMLElement).dataset?.box;
    const step = steps[event.key];
    if (!from || !step) return;
    // Otherwise the arrow would open the menu of the box.
    event.preventDefault();
    event.stopPropagation();
    let row = rows.findIndex((one) => from.startsWith(`${one.id} `));
    let column = columns.findIndex((one) => from.endsWith(` ${one.id}`));
    for (;;) {
      row += step[0];
      column += step[1];
      const cell = rows[row]?.cells[column];
      if (!cell) return;
      if (cell.disabled) continue;
      event.currentTarget
        .querySelector<HTMLElement>(
          `[data-box="${rows[row]?.id} ${columns[column]?.id}"]`,
        )
        ?.focus();
      return;
    }
  };

  return (
    <table className={styles.table} onKeyDownCapture={move}>
      <caption className={hidden.hidden}>{label}</caption>
      <thead>
        <tr>
          <th scope="col" className={styles.first}>
            {titleHeader}
          </th>
          {columns.map((column) => (
            <th
              key={column.id}
              scope="col"
              className={styles.column}
              title={column.note}
            >
              {column.name}
              {column.action && <div>{column.action}</div>}
            </th>
          ))}
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.id}>
          <tr>
            <th
              scope="rowgroup"
              colSpan={columns.length + 1}
              className={styles.group}
            >
              <span className={styles.groupLine}>
                <span className={styles.groupText}>
                  <strong className={styles.groupTitle}>{group.title}</strong>
                  {group.note && (
                    <span className={styles.groupNote}>{group.note}</span>
                  )}
                </span>
                {group.action}
              </span>
            </th>
          </tr>
          {group.rows.map((row) => (
            <tr key={row.id} className={styles.row}>
              <th scope="row" className={styles.name}>
                {row.name}
                {row.note && <span className={styles.note}>{row.note}</span>}
              </th>
              {columns.map((column, i) => {
                const cell = row.cells[i];
                const id = `${row.id} ${column.id}`;
                return (
                  <td key={column.id} className={styles.cell}>
                    {cell && (
                      <Box
                        id={id}
                        name={`${column.name}, ${row.name}`}
                        levels={row.levels}
                        cell={cell}
                        stop={id === stop}
                        onStop={() => setLast(id)}
                        onChange={(value) => onChange(row.id, column.id, value)}
                      />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function Box({
  id,
  name,
  levels,
  cell,
  stop,
  onStop,
  onChange,
}: {
  id: string;
  name: string;
  levels: readonly Level[];
  cell: LevelTableRow["cells"][number];
  stop: boolean;
  onStop: () => void;
  onChange: (value: string) => void;
}) {
  const now = levels.find((level) => level.value === cell.value);
  const menu = levels.some((level) => level.strength === "some");
  const other = levels.find((level) => level.value !== cell.value);
  const strength = now?.strength ?? "none";
  const box = (
    <button
      type="button"
      data-box={id}
      className={cx(styles.box, styles[strength], menu && styles.menu)}
      disabled={cell.disabled}
      tabIndex={stop ? 0 : -1}
      onFocus={onStop}
      aria-label={`${name}${menu ? `: ${now?.label ?? ""}` : ""}${
        cell.changed ? ", changed from the default" : ""
      }`}
      {...(!menu && {
        role: "switch",
        "aria-checked": strength !== "none",
        onClick: () => other && onChange(other.value),
      })}
    >
      {now?.label}
      {menu && <Icon name="chevron" />}
      {cell.changed && <span className={styles.dot} />}
    </button>
  );
  if (!menu) return box;
  return (
    <Menu
      align="end"
      trigger={box}
      items={levels.map((level) => ({
        label: level.label,
        ...(level.note && { note: level.note }),
        checked: level.value === cell.value,
        onSelect: () => {
          if (level.value !== cell.value) onChange(level.value);
        },
      }))}
    />
  );
}
