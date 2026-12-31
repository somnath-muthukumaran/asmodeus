import { Dialog as Radix } from "radix-ui";
import { type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { Flag, type FlagProps } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import dialog from "../../dialog/Dialog.module.css";
import { useReturnFocus } from "../../dialog/useReturnFocus.ts";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./JumpBox.module.css";

export type JumpRow = {
  id: string;
  icon: IconName;
  title: string;
  /** A number, or where it stands. */
  note?: string;
  /** Another place that it belongs to. */
  place?: string | undefined;
  state?: Pick<FlagProps, "tone" | "word"> | undefined;
  when?: string | undefined;
  /** Leaves the box open, for what only changes the search. */
  stays?: boolean;
  onOpen: () => void;
};

export type JumpSection = { name: string; rows: JumpRow[] };

export type JumpBoxProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Where it looks. Backspace in the empty box changes it too. */
  scope?: { word: string; hint: string; onClick: () => void } | undefined;
  /** What it looks for. Tab goes from one to the next. */
  filters: { value: string; label: string; count?: number }[];
  filter: string;
  onFilterChange: (value: string) => void;
  sections: JumpSection[];
  /** The row that Enter opens. */
  active: number;
  onActiveChange: (row: number) => void;
  /** Above the rows, when nothing was found or something is missing. */
  message?: ReactNode;
  /** Said at the end, and read out when it changes. */
  foot: string;
};

/** The part of a title that was searched for stands out. */
function Marked({ text, search }: { text: string; search: string }) {
  const words = search.trim().toLowerCase();
  const at = words ? text.toLowerCase().indexOf(words) : -1;
  if (at < 0) return text;
  const end = at + words.length;
  return (
    <>
      {text.slice(0, at)}
      <mark className={styles.mark}>{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/** Finds and opens anything, with the keyboard alone. */
export function JumpBox({
  open,
  onOpenChange,
  label,
  value,
  onValueChange,
  scope,
  filters,
  filter,
  onFilterChange,
  sections,
  active,
  onActiveChange,
  message,
  foot,
}: JumpBoxProps) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const focus = useReturnFocus();
  const rows = sections.flatMap((section) => section.rows);
  const at = Math.min(active, rows.length - 1);
  const optionId = (row: number) => `${id}-${row}`;

  const choose = (row: JumpRow | undefined) => {
    if (!row) return;
    if (!row.stays) onOpenChange(false);
    row.onOpen();
  };
  const move = (to: number) => {
    onActiveChange(to);
    document.getElementById(optionId(to))?.scrollIntoView({ block: "nearest" });
  };
  const pressed = (event: KeyboardEvent) => {
    // While letters are put together, the keys belong to them.
    if (event.nativeEvent.isComposing) return;
    const { key } = event;
    if (key === "Tab") {
      const now = filters.findIndex((one) => one.value === filter);
      const step = event.shiftKey ? filters.length - 1 : 1;
      const next = filters[(now + step) % filters.length];
      if (next) onFilterChange(next.value);
    } else if (key === "Backspace" && !value && scope) scope.onClick();
    else if (key === "Enter") choose(rows[at]);
    else if (rows.length && key === "ArrowDown") move((at + 1) % rows.length);
    else if (rows.length && key === "ArrowUp")
      move((at - 1 + rows.length) % rows.length);
    else return;
    event.preventDefault();
    // The dialog would take Tab for itself.
    event.stopPropagation();
  };

  let row = -1;
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className={dialog.scrim} />
        <Radix.Content
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={(event) => {
            // The page that was opened has taken the focus.
            if (document.activeElement !== document.body)
              event.preventDefault();
            else focus.onCloseAutoFocus(event);
          }}
          aria-describedby={undefined}
          className={styles.box}
        >
          <Radix.Title className={hidden.hidden}>{label}</Radix.Title>
          <div className={styles.head}>
            <Icon name="search" />
            {scope && (
              <button
                type="button"
                tabIndex={-1}
                className={styles.scope}
                title={scope.hint}
                aria-label={`${scope.word}. ${scope.hint}`}
                onClick={scope.onClick}
              >
                {scope.word}
              </button>
            )}
            <input
              className={styles.input}
              role="combobox"
              aria-label={label}
              aria-expanded
              aria-autocomplete="list"
              aria-controls={id}
              aria-activedescendant={at < 0 ? undefined : optionId(at)}
              placeholder={`${label}…`}
              autoComplete="off"
              spellCheck={false}
              value={value}
              onKeyDown={pressed}
              onChange={(event) => {
                onValueChange(event.target.value);
                if (list.current) list.current.scrollTop = 0;
              }}
            />
            <Radix.Close asChild>
              <button type="button" className={styles.key} aria-label="Close">
                esc
              </button>
            </Radix.Close>
          </div>
          <fieldset className={styles.filters}>
            <legend className={hidden.hidden}>Show</legend>
            {filters.map((one) => (
              <button
                key={one.value}
                type="button"
                tabIndex={-1}
                className={styles.filter}
                aria-pressed={one.value === filter}
                onClick={() => onFilterChange(one.value)}
              >
                {one.label}
                {one.count !== undefined && (
                  <span className={styles.count}>{one.count}</span>
                )}
              </button>
            ))}
          </fieldset>
          <div ref={list} className={styles.list}>
            {message && <div className={styles.message}>{message}</div>}
            <div role="listbox" id={id} aria-label="Results">
              {sections.map((section) => (
                // biome-ignore lint/a11y/useSemanticElements: a group of options
                <div
                  key={section.name}
                  role="group"
                  aria-label={section.name}
                  className={styles.section}
                >
                  <div className={styles.heading} aria-hidden="true">
                    {section.name}
                  </div>
                  {section.rows.map((one) => {
                    row += 1;
                    const mine = row;
                    return (
                      // The keys go to the box above, which names this row.
                      // biome-ignore lint/a11y/useKeyWithClickEvents: see above
                      <div
                        key={one.id}
                        id={optionId(mine)}
                        role="option"
                        tabIndex={-1}
                        aria-selected={mine === at}
                        className={cx(styles.row, mine === at && styles.active)}
                        onMouseMove={() => mine !== at && onActiveChange(mine)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose(one)}
                      >
                        <Icon name={one.icon} />
                        <span className={styles.title}>
                          <Marked text={one.title} search={value} />
                        </span>{" "}
                        <span className={styles.note}>{one.note}</span>
                        <span className={styles.end}>
                          {one.place && (
                            <span className={styles.place}>{one.place}</span>
                          )}
                          {one.state && <Flag {...one.state} />}
                          {one.when && (
                            <span className={styles.when}>{one.when}</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className={styles.foot}>
            <span aria-hidden="true">
              <kbd>↑</kbd> <kbd>↓</kbd> to move
            </span>
            <span aria-hidden="true">
              <kbd>↵</kbd> to open
            </span>
            <span aria-hidden="true">
              <kbd>tab</kbd> to change filter
            </span>
            <span role="status" className={styles.said}>
              {foot}
            </span>
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
