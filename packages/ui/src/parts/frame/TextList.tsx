import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../button/Button.tsx";
import { IconButton } from "../../button/IconButton.tsx";
import { TextField } from "../../field/TextField.tsx";
import styles from "./TextList.module.css";

export type TextListProps = {
  heading: string;
  /** What being on this list means. */
  text?: string;
  /** `fixed` stands there for good, with this reason read out and shown. */
  lines: { text: string; fixed?: string }[];
  emptyText: string;
  /** Leave out where nothing can be added. Gives back why it was not taken. */
  onAdd?: ((text: string) => string | undefined) | undefined;
  /** The name of the field, for example "Add a pattern". */
  addLabel?: string;
  onRemove?: ((text: string) => void) | undefined;
  disabled?: boolean;
};

/** Short texts, such as patterns or commands, that a person adds and removes. */
export function TextList({
  heading,
  text,
  lines,
  emptyText,
  onAdd,
  addLabel = "Add a line",
  onRemove,
  disabled = false,
}: TextListProps) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [refused, setRefused] = useState<string>();
  // The button of a line goes with its line. The focus stays in the list.
  const box = useRef<HTMLElement>(null);
  const before = useRef(lines.length);
  useEffect(() => {
    const fewer = lines.length < before.current;
    before.current = lines.length;
    const active = document.activeElement;
    if (fewer && (!active || active === document.body)) box.current?.focus();
  }, [lines.length]);
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || disabled) return;
    const why = onAdd?.(draft.trim());
    setRefused(why);
    if (!why) setDraft("");
  };
  return (
    <section
      ref={box}
      tabIndex={-1}
      className={styles.list}
      aria-labelledby={id}
    >
      <h3 id={id} className={styles.heading}>
        {heading}
      </h3>
      {text && <p className={styles.text}>{text}</p>}
      {lines.length === 0 && <p className={styles.text}>{emptyText}</p>}
      {lines.length > 0 && (
        <ul className={styles.lines}>
          {lines.map((line) => (
            <li key={line.text} className={styles.line}>
              <code>{line.text}</code>
              {line.fixed ? (
                <span className={styles.fixed}>{line.fixed}</span>
              ) : (
                onRemove && (
                  <IconButton
                    icon="close"
                    label={`Remove ${line.text}`}
                    disabled={disabled}
                    onClick={() => onRemove(line.text)}
                  />
                )
              )}
            </li>
          ))}
        </ul>
      )}
      {onAdd && (
        <form className={styles.add} onSubmit={add}>
          <TextField
            label={`${addLabel}: ${heading}`}
            hideLabel
            placeholder={addLabel}
            value={draft}
            maxLength={200}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            {...(refused && { error: refused })}
            onChange={(event) => {
              setDraft(event.target.value);
              setRefused(undefined);
            }}
          />
          <Button type="submit" disabled={disabled || !draft.trim()}>
            Add
          </Button>
        </form>
      )}
    </section>
  );
}
