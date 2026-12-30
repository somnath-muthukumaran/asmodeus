// What an agent says, thinks and does, the oldest first, as one conversation.
import { useEffect, useRef } from "react";
import { Flag } from "../../chip/Status.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Written } from "../read/Written.tsx";
import { Message } from "../talk/Message.tsx";
import styles from "./WorkStream.module.css";

export type WorkItem = {
  key: string;
  time: string;
  /**
   * said: by the agent, as text with marks. did: a command or a changed file.
   * person: a message to the agent. event: anything else that happened.
   */
  kind: "said" | "did" | "person" | "event";
  text: string;
  /** Who wrote it, for a person. */
  name?: string | undefined;
  /** A command or a path beside the text. */
  code?: string | undefined;
  /** Said at the end, for example how long it took. */
  note?: string | undefined;
  /** The word for an error, for example "Failed". */
  error?: string | undefined;
  /** Plain text that opens. */
  details?: string | undefined;
  detailsLabel?: string | undefined;
};

export type WorkStreamProps = {
  label: string;
  items: WorkItem[];
  /** What it does at this moment. Left out when nothing runs. */
  now?: string | undefined;
};

/** Pixels from the end that still count as being there. */
const near = 40;

export function WorkStream({ label, items, now }: WorkStreamProps) {
  const box = useRef<HTMLElement>(null);
  const atEnd = useRef(true);
  const last = items.at(-1)?.key;
  useEffect(() => {
    const element = box.current;
    if (element && atEnd.current) element.scrollTop = element.scrollHeight;
  }, [last, now]);

  return (
    <section
      ref={box}
      className={styles.stream}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it
      tabIndex={0}
      onScroll={({ currentTarget: element }) => {
        atEnd.current =
          element.scrollHeight - element.scrollTop - element.clientHeight <
          near;
      }}
    >
      <ul className={styles.list}>
        {items.map((item) => (
          <li key={item.key} className={cx(styles.item, styles[item.kind])}>
            <Item item={item} />
          </li>
        ))}
      </ul>
      {now && (
        <p className={styles.now}>
          <Spinner />
          {now}
        </p>
      )}
    </section>
  );
}

function Item({ item }: { item: WorkItem }) {
  const { kind, text, time, code, note, error, details } = item;
  if (kind === "person") {
    return (
      <Message
        from="person"
        name={item.name ?? ""}
        time={time}
        {...(note && { note })}
      >
        {text}
      </Message>
    );
  }
  const line = (
    <>
      {error && <Flag tone="bad" word={error} />}
      {text && <span>{text}</span>}
      {code && <code className={styles.code}>{code}</code>}
      {note && <span className={styles.note}>{note}</span>}
    </>
  );
  return (
    <>
      {kind === "said" ? (
        <Written text={text} />
      ) : (
        details === undefined && (
          <p className={styles.line} title={time}>
            {line}
          </p>
        )
      )}
      {details !== undefined && (
        <details>
          <summary className={styles.summary} title={time}>
            {kind === "said" ? item.detailsLabel : line}
          </summary>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it */}
          <pre tabIndex={0} className={styles.pre}>
            {details}
          </pre>
        </details>
      )}
    </>
  );
}
