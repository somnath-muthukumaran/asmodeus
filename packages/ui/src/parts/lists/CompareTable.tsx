import type { ReactNode } from "react";
import { Flag } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import hidden from "../../visually-hidden.module.css";
import styles from "./ScrollTable.module.css";
import { ScrollTable } from "./ScrollTable.tsx";

export type CompareTableOption = { id: string; name: ReactNode };

export type CompareTableGroup = {
  title?: string;
  rows: {
    id: string;
    name: string;
    /** One for each option: text or a control. */
    cells: ReactNode[];
  }[];
};

export type CompareTableProps = {
  /** Read out as the name of the table. */
  label: string;
  options: CompareTableOption[];
  groups: CompareTableGroup[];
  /** The id of the chosen option. */
  chosen?: string;
  chosenWord?: string;
  /** Read out above the names of the properties. */
  propertyHeader?: string;
  empty?: string;
};

export function CompareTable({
  label,
  options,
  groups,
  chosen,
  chosenWord = "Chosen",
  propertyHeader = "Property",
  empty = "Nothing to compare",
}: CompareTableProps) {
  if (!options.length || !groups.some((group) => group.rows.length)) {
    return <p className={styles.empty}>{empty}</p>;
  }
  return (
    <ScrollTable label={label}>
      <thead>
        <tr>
          <th scope="col">
            <span className={hidden.hidden}>{propertyHeader}</span>
          </th>
          {options.map((option) => (
            <th
              key={option.id}
              scope="col"
              className={cx(styles.head, option.id === chosen && styles.chosen)}
            >
              {option.name}
              {option.id === chosen && (
                <span className={styles.flag}>
                  <Flag tone="good" word={chosenWord} />
                </span>
              )}
            </th>
          ))}
        </tr>
      </thead>
      {groups.map((group, index) => (
        <tbody key={group.title ?? index}>
          {group.title && (
            <tr>
              <th
                scope="colgroup"
                colSpan={options.length + 1}
                className={styles.groupTitle}
              >
                <span className={styles.groupName}>{group.title}</span>
              </th>
            </tr>
          )}
          {group.rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className={styles.name}>
                {row.name}
              </th>
              {options.map((option, at) => (
                <td
                  key={option.id}
                  className={cx(
                    styles.cell,
                    option.id === chosen && styles.chosen,
                    option.id === chosen && styles.chosenCell,
                  )}
                >
                  {row.cells[at]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      ))}
    </ScrollTable>
  );
}
