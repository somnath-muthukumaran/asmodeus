// What was said, the oldest first. Every message can be copied, and the own
// last one can be changed.
import type { PersonShort, Message as Said } from "@asmodeus/contracts";
import { Button, Message, TextArea, Written } from "@asmodeus/ui";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ApiError } from "../../app/api.ts";
import { useSession } from "../../lib/session.ts";
import { plain } from "../asking.tsx";
import { useParts } from "../context.ts";
import { when } from "../time.tsx";
import styles from "./Talk.module.css";

/** Pixels from the end that still count as being there. */
const near = 40;

export type TalkProps = {
  messages: Said[];
  /** For the names of others who wrote. */
  people?: PersonShort[];
  /** Left out where nothing can be changed. */
  onEdit?: (message: Said, text: string) => Promise<unknown>;
  /** What stands under one message, for example its cards. */
  below?: (message: Said) => ReactNode;
};

export function Talk({ messages, people = [], onEdit, below }: TalkProps) {
  const { me } = useParts();
  const { connection } = useSession();
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  const count = messages.length;
  useLayoutEffect(() => {
    const box = list.current;
    if (box && count && atEnd.current) box.scrollTop = box.scrollHeight;
  }, [count]);

  // A smaller window or larger text must not hide what was said last.
  useEffect(() => {
    const box = list.current;
    if (!box || !globalThis.ResizeObserver) return;
    const seen = new ResizeObserver(() => {
      if (atEnd.current) box.scrollTop = box.scrollHeight;
    });
    seen.observe(box);
    for (const one of box.children) seen.observe(one);
    return () => seen.disconnect();
  }, [count]);

  const own = messages.findLast((m) => m.personId === me.person.id);
  const name = (id: string | undefined) => {
    if (!id) return "Asmodeus";
    if (id === me.person.id) return "You";
    return people.find((p) => p.id === id)?.name ?? "Someone";
  };

  return (
    <div
      ref={list}
      className={styles.talk}
      onScroll={({ currentTarget: box }) => {
        atEnd.current =
          box.scrollHeight - box.scrollTop - box.clientHeight < near;
      }}
    >
      {messages.map((message) => (
        <One
          key={message.id}
          message={message}
          name={name(message.personId)}
          onEdit={
            message === own && connection.wait === undefined
              ? onEdit
              : undefined
          }
          below={below?.(message)}
        />
      ))}
    </div>
  );
}

function One({
  message,
  name,
  onEdit,
  below,
}: {
  message: Said;
  name: string;
  onEdit: TalkProps["onEdit"] | undefined;
  below: ReactNode;
}) {
  const { done } = useParts();
  /** The message as the person saw it when they began to change it. */
  const [seen, setSeen] = useState<Said>();
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const back = useRef(false);

  // After the field is gone, the focus returns to its button.
  useEffect(() => {
    if (seen || !back.current) return;
    back.current = false;
    for (const button of box.current?.querySelectorAll("button") ?? []) {
      if (button.textContent === "Edit") button.focus();
    }
  }, [seen]);

  const close = () => {
    back.current = true;
    setSeen(undefined);
    setError(undefined);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.text);
      done("Copied.");
    } catch {
      done("Could not copy. Select the text and copy it by hand.");
    }
  };
  const save = async () => {
    if (!seen || !onEdit || busy || !text.trim()) return;
    setBusy(true);
    try {
      await onEdit(seen, text.trim());
      close();
    } catch (reason) {
      setError(plain(reason));
      // Saving once more is then about what is there now.
      if (reason instanceof ApiError && reason.saved) {
        setSeen(reason.saved as Said);
      }
    }
    setBusy(false);
  };

  return (
    <div ref={box} className={styles.one}>
      <Message
        from={message.personId ? "person" : "app"}
        name={name}
        time={when(new Date(message.createdAt), new Date())}
        {...(message.editedAt && { note: "edited" })}
        {...(message.files && { files: message.files })}
        actions={
          seen
            ? []
            : [
                { label: "Copy", onSelect: () => void copy() },
                ...(onEdit
                  ? [
                      {
                        label: "Edit",
                        onSelect: () => {
                          setText(message.text);
                          setSeen(message);
                        },
                      },
                    ]
                  : []),
              ]
        }
      >
        {seen ? (
          <div className={styles.edit}>
            <TextArea
              label="Your message"
              hideLabel
              autoFocus
              value={text}
              onFocus={({ target }) =>
                target.setSelectionRange(
                  target.value.length,
                  target.value.length,
                )
              }
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.stopPropagation();
                close();
              }}
            />
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <div className={styles.buttons}>
              <Button
                variant="main"
                busy={busy}
                disabled={!text.trim() || !onEdit}
                onClick={() => void save()}
              >
                Save
              </Button>
              <Button onClick={close}>Cancel</Button>
            </div>
          </div>
        ) : message.personId ? (
          message.text
        ) : (
          <Written text={message.text} />
        )}
      </Message>
      {below}
    </div>
  );
}
