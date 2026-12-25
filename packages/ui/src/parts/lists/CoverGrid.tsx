import { Flag } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import styles from "./ScrollTable.module.css";
import { ScrollTable } from "./ScrollTable.tsx";

export type CoverGridItem = { id: string; name: string };

export type CoverGridPoint = {
  id: string;
  name: string;
  /** Ids of the items that cover it. */
  by: string[];
};

export type CoverGridProps = {
  /** Read out as the name of the grid. */
  label: string;
  /** Head of the column with the points. */
  pointsHeader: string;
  points: CoverGridPoint[];
  items: CoverGridItem[];
  coversWord?: string;
  uncoveredWord?: string;
  idleWord?: string;
  empty?: string;
};

export function CoverGrid({
  label,
  pointsHeader,
  points,
  items,
  coversWord = "Covers",
  uncoveredWord = "Nothing covers this",
  idleWord = "Covers nothing",
  empty = "Nothing to cover",
}: CoverGridProps) {
  if (!points.length && !items.length) {
    return <p className={styles.empty}>{empty}</p>;
  }
  const rows = points.map((point) => ({ ...point, set: new Set(point.by) }));
  return (
    <ScrollTable label={label}>
      <thead>
        <tr>
          <th scope="col" className={styles.corner}>
            {pointsHeader}
          </th>
          {items.map((item) => (
            <th key={item.id} scope="col" className={styles.head}>
              {item.name}
              {!rows.some((row) => row.set.has(item.id)) && (
                <span className={styles.flag}>
                  <Flag tone="warn" word={idleWord} />
                </span>
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <th scope="row" className={cx(styles.cell, styles.name)}>
              {row.name}
              {!items.some((item) => row.set.has(item.id)) && (
                <span className={styles.flag}>
                  <Flag tone="bad" word={uncoveredWord} />
                </span>
              )}
            </th>
            {items.map((item) => (
              <td key={item.id}>
                {row.set.has(item.id) && (
                  <span className={styles.mark}>
                    <span className={styles.dot} aria-hidden="true" />
                    {coversWord}
                  </span>
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </ScrollTable>
  );
}
