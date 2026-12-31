import type { ReactNode } from "react";
import { cx } from "../cx.ts";
import hidden from "../visually-hidden.module.css";
import styles from "./Table.module.css";

export type TableColumn = {
  header: string;
  align?: "start" | "end" | "center";
};

export type TableProps = {
  /** Says what the table lists. */
  caption: string;
  hideCaption?: boolean;
  columns: TableColumn[];
  /** One cell for each column. The first cell names the row. */
  rows: { id: string; cells: ReactNode[] }[];
  /** The last row, with the sums. One cell for each column. */
  foot?: ReactNode[];
};

export function Table({
  caption,
  hideCaption,
  columns,
  rows,
  foot,
}: TableProps) {
  const align = (index: number) => styles[columns[index]?.align ?? "start"];
  const cellsOf = (cells: ReactNode[]) =>
    cells.map((cell, index) => {
      const Cell = index === 0 ? "th" : "td";
      return (
        <Cell
          // Cells stand for their column, which does not move.
          key={columns[index]?.header}
          {...(index === 0 && { scope: "row" })}
          className={cx(styles.cell, align(index))}
        >
          {cell}
        </Cell>
      );
    });
  return (
    <div className={styles.frame}>
      <table className={styles.table}>
        <caption className={cx(styles.caption, hideCaption && hidden.hidden)}>
          {caption}
        </caption>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th
                key={column.header}
                scope="col"
                className={cx(styles.header, align(index))}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={styles.row}>
              {cellsOf(row.cells)}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr className={cx(styles.row, styles.foot)}>{cellsOf(foot)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
