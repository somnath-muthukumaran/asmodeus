import { Popover } from "radix-ui";
import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { SearchField } from "../field/SearchField.tsx";
import { Icon } from "../icon/Icon.tsx";
import styles from "./PickMenu.module.css";

export type PickOption = {
  value: string;
  label: string;
  note?: string;
  /** An avatar or the like. */
  start?: ReactNode;
};

export type PickMenuProps = {
  /** A button. It opens the list and gets the focus back. */
  trigger: ReactElement;
  /** The question, for example "Owner of PAY-131". */
  title: string;
  options: PickOption[];
  value?: string | undefined;
  onPick: (value: string) => void;
  /** With more options than this, there is a field to filter them. */
  filterAbove?: number;
  filterLabel?: string;
  noneText?: string;
};

/** One of a list, also a long one. Choosing closes it. */
export function PickMenu({
  trigger,
  title,
  options,
  value,
  onPick,
  filterAbove = 7,
  filterLabel = "Filter",
  noneText = "Nothing matches.",
}: PickMenuProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const filtered = options.length > filterAbove;
  const wanted = query.trim().toLowerCase();
  const shown = wanted
    ? options.filter((o) => o.label.toLowerCase().includes(wanted))
    : options;

  // The arrows go through the field and the entries.
  const move = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const stops = [
      ...(box.current?.querySelectorAll<HTMLElement>("input, [data-option]") ??
        []),
    ];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    stops[(at + step + stops.length) % stops.length]?.focus();
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
      }}
    >
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={box}
          className={styles.box}
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label={title}
          onKeyDown={move}
          onOpenAutoFocus={(event) => {
            // On the field, or else on the one that is chosen.
            if (filtered) return;
            const chosen = box.current?.querySelector<HTMLElement>(
              '[aria-pressed="true"]',
            );
            if (!chosen) return;
            event.preventDefault();
            chosen.focus();
          }}
        >
          <p className={styles.title}>{title}</p>
          {filtered && (
            <SearchField
              label={filterLabel}
              value={query}
              onValueChange={setQuery}
            />
          )}
          <div className={styles.list}>
            {shown.map((option) => (
              <button
                key={option.value}
                type="button"
                data-option
                className={styles.option}
                aria-pressed={option.value === value}
                onClick={() => {
                  setOpen(false);
                  setQuery("");
                  if (option.value !== value) onPick(option.value);
                }}
              >
                {/* The name is beside it, so it is not read twice. */}
                {option.start && <span aria-hidden="true">{option.start}</span>}
                <span className={styles.words}>
                  <span className={styles.name}>{option.label}</span>{" "}
                  {option.note && (
                    <span className={styles.note}>{option.note}</span>
                  )}
                </span>
                <span className={styles.mark}>
                  {option.value === value && <Icon name="approve" />}
                </span>
              </button>
            ))}
          </div>
          {shown.length === 0 && (
            <p className={styles.none} role="status">
              {noneText}
            </p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
