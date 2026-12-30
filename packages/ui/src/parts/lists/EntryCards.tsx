import { type KeyboardEvent, useId } from "react";
import { Status, type StatusProps } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import { Mark } from "../../mark/Mark.tsx";
import { Written } from "../read/Written.tsx";
import styles from "./EntryCards.module.css";
import { step, useRoving } from "./roving.ts";

export type EntryCard = {
  id: string;
  /** What kind of entry it is, in words, with its sign. */
  kind: string;
  icon?: IconName;
  /** Work is going on: a turning sign in place of the icon. */
  busy?: boolean;
  /** How old it is. */
  age?: string;
  title: string;
  /** One text, or a line for each thing that is joined here. */
  text?: string | { text: string; waiting?: boolean }[];
  status?: StatusProps;
  /** Letters of the app, and its whole name. */
  mark?: { text: string; name: string };
  number?: string | undefined;
  /** The name of the thing it is about. */
  item?: string | undefined;
  /** It waits for the person reading. */
  waiting?: boolean;
  /** Nothing is left to do here. */
  quiet?: boolean;
};

export type EntryCardsGroup = {
  id: string;
  title: string;
  /** Beside the number, for example "2 at work". */
  note?: string | undefined;
  tone?: "neutral" | "you" | "bad";
  /** Shows a choice of the cards, so their number says nothing. */
  uncounted?: boolean;
  cards: EntryCard[];
};

export type EntryCardsProps = {
  /** Read out as the name of the list. */
  label: string;
  groups: EntryCardsGroup[];
  /** The card that is open beside the list. */
  current?: string | undefined;
  onOpen: (id: string) => void;
};

/** Cards in groups, as many side by side as fit. One tab stop, then arrows. */
export function EntryCards({
  label,
  groups,
  current,
  onOpen,
}: EntryCardsProps) {
  const id = useId();
  const ids = groups.flatMap((group) => group.cards.map((card) => card.id));
  // The open card is where Tab arrives.
  const [stop, setStop] = useRoving(ids, current);

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const from = event.target as HTMLElement;
    if (!from.matches("[data-entry]")) return;
    const all = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[data-entry]"),
    ];
    const key =
      { ArrowLeft: "ArrowUp", ArrowRight: "ArrowDown" }[event.key] ?? event.key;
    const to = step(key, all.indexOf(from), all.length);
    if (to === undefined || event.metaKey || event.ctrlKey || event.altKey)
      return;
    event.preventDefault();
    all[to]?.focus();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields
    <div
      role="group"
      aria-label={label}
      className={styles.groups}
      onKeyDown={move}
    >
      {groups.map((group, index) => (
        <section key={group.id} aria-labelledby={`${id}-${index}`}>
          <div className={cx(styles.head, styles[group.tone ?? "neutral"])}>
            <h2 id={`${id}-${index}`} className={styles.name}>
              {group.title}
            </h2>
            {!group.uncounted && (
              <span className={styles.number}>{group.cards.length}</span>
            )}
            {group.note && (
              <span className={styles.note}>
                <span className={styles.spin} aria-hidden="true" />
                {group.note}
              </span>
            )}
          </div>
          <ul className={styles.cards}>
            {group.cards.map((card) => (
              <li key={card.id} className={styles.item}>
                <button
                  type="button"
                  data-entry
                  className={cx(
                    styles.card,
                    card.waiting && styles.waiting,
                    card.waiting && group.tone === "you" && styles.urged,
                    card.quiet && styles.quiet,
                  )}
                  aria-current={card.id === current || undefined}
                  tabIndex={card.id === stop ? 0 : -1}
                  onFocus={() => setStop(card.id)}
                  onClick={() => onOpen(card.id)}
                >
                  <span className={styles.kind}>
                    {card.busy ? (
                      <span className={styles.spin} aria-hidden="true" />
                    ) : (
                      card.icon && <Icon name={card.icon} />
                    )}
                    <span className={styles.word}>{card.kind}</span>{" "}
                    <span className={styles.age}>{card.age}</span>
                  </span>{" "}
                  <span className={styles.title}>
                    <Written inline text={card.title} />
                  </span>{" "}
                  {typeof card.text === "string" ? (
                    <span className={styles.text}>
                      <Written inline text={card.text} />
                    </span>
                  ) : (
                    card.text?.map((line, at) => (
                      <span
                        key={at}
                        className={cx(styles.line, line.waiting && styles.dot)}
                      >
                        <Written inline text={line.text} />{" "}
                      </span>
                    ))
                  )}{" "}
                  <span className={styles.foot}>
                    {card.status && <Status {...card.status} plain />}{" "}
                    {card.mark && (
                      <Mark
                        size="small"
                        text={card.mark.text}
                        name={card.mark.name}
                      />
                    )}{" "}
                    {card.number && (
                      <span className={styles.id}>{card.number}</span>
                    )}{" "}
                    {card.item && (
                      <span className={styles.about}>{card.item}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
