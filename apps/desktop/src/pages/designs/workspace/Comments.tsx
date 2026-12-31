// The comments on a screen, each with the number of its pin.
import type {
  PersonShort,
  Screen,
  ScreenComment,
  ScreenFileState,
} from "@asmodeus/contracts";
import {
  Button,
  CommentBeside,
  Flag,
  Menu,
  type MenuItem,
  PickMenu,
  type PinnedScreenPlace,
  TextArea,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useParts } from "../../../parts/context.ts";
import { when } from "../../../parts/time.tsx";
import { fileStates, namesOf } from "./places.ts";
import type { Say } from "./Viewer.tsx";
import styles from "./Workspace.module.css";

const nobody = "nobody";

export function NewComment({
  screen,
  state,
  place,
  say,
  onClose,
}: {
  screen: Screen;
  state: ScreenFileState;
  place: PinnedScreenPlace;
  say: Say;
  onClose: () => void;
}) {
  const { me } = useParts();
  const draft = useDraft(me.person.id, `screen/${screen.id}/comment`, "");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const text = draft.value.trim();
    if (!text) return;
    setBusy(true);
    const kept = await say(
      "comment-on-screen",
      { screenId: screen.id, fileState: state, ...place, text },
      "The comment on a screen",
    );
    setBusy(false);
    if (!kept) return;
    draft.clear();
    onClose();
  };
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <TextArea
        label="New comment"
        hint="Click on the screen to say where it belongs."
        placeholder="Say what you think"
        value={draft.value}
        maxLength={5000}
        autoFocus
        onChange={(event) => draft.change(event.target.value)}
      />
      <span className={styles.end}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          type="submit"
          variant="main"
          busy={busy}
          disabled={!draft.value.trim()}
        >
          Post
        </Button>
      </span>
    </form>
  );
}

export function Comments({
  pins,
  screen,
  chosen,
  onChoose,
  people,
  mayChange,
  say,
  agent,
}: {
  pins: { one: ScreenComment; sign: string }[];
  screen: Screen;
  chosen: string | undefined;
  onChoose: (id: string) => void;
  people: PersonShort[];
  /** This person may settle the comments of others. */
  mayChange: boolean;
  say: Say;
  /** Asks for the change at once. False when that has to wait for the card. */
  agent: ((text: string) => boolean) | undefined;
}) {
  const [settled, setSettled] = useState(false);
  const open = pins.filter(({ one }) => !one.resolvedAt);
  const shown = settled ? pins : open;
  return (
    <>
      <div className={styles.head}>
        <h3 className={styles.heading}>Comments {open.length || ""}</h3>
        {pins.length > open.length && (
          <Button variant="quiet" onClick={() => setSettled(!settled)}>
            {settled ? "Hide resolved" : "Show resolved"}
          </Button>
        )}
      </div>
      {!shown.length && (
        <p className={styles.quiet}>
          No open comments. Use Comment to pin one to the screen.
        </p>
      )}
      {shown.map((pin) => (
        <One
          key={pin.one.id}
          {...pin}
          {...{ screen, onChoose, people, mayChange, say, agent }}
          chosen={chosen === pin.one.id}
        />
      ))}
    </>
  );
}

function One({
  one,
  sign,
  screen,
  chosen,
  onChoose,
  people,
  mayChange,
  say,
  agent,
}: {
  one: ScreenComment;
  sign: string;
  screen: Screen;
  chosen: boolean;
  onChoose: (id: string) => void;
  people: PersonShort[];
  mayChange: boolean;
  say: Say;
  agent: ((text: string) => boolean) | undefined;
}) {
  const { me, ask, done } = useParts();
  const [changing, setChanging] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosen) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [chosen]);

  const mine = one.personId === me.person.id;
  const open = !one.resolvedAt;
  const name = namesOf(people, me.person.id);
  const who = mine ? "You" : name(one.personId);
  const change = (body: Record<string, unknown>, what: string) =>
    say("change-screen-comment", { commentId: one.id, ...body }, what);
  const resolve = (resolved: boolean) =>
    change({ resolved }, "Resolving a comment");
  const settles = mine || mayChange || one.forId === me.person.id;
  const state = fileStates.find((s) => s.value === one.fileState)?.label;

  const more: MenuItem[] = [
    ...(!open && settles
      ? [{ label: "Open again", onSelect: () => void resolve(false) }]
      : []),
    ...(mine
      ? [
          { label: "Change", onSelect: () => setChanging(one.text) },
          {
            label: "Delete",
            danger: true,
            onSelect: () =>
              ask({
                title: "Delete your comment?",
                text: "It goes with its answers and cannot be brought back.",
                confirmLabel: "Delete",
                danger: true,
                run: async () => {
                  await change({ delete: true }, "Deleting a comment");
                },
              }),
          },
        ]
      : []),
  ];

  if (changing !== undefined) {
    return (
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!changing.trim()) return;
          void change({ text: changing.trim() }, "The changed comment").then(
            (kept) => kept && setChanging(undefined),
          );
        }}
      >
        <TextArea
          label="Change your comment"
          value={changing}
          maxLength={5000}
          autoFocus
          onChange={(event) => setChanging(event.target.value)}
        />
        <span className={styles.end}>
          <Button onClick={() => setChanging(undefined)}>Cancel</Button>
          <Button type="submit" variant="main" disabled={!changing.trim()}>
            Save
          </Button>
        </span>
      </form>
    );
  }
  return (
    <div ref={box} className={styles.comment} data-chosen={chosen || undefined}>
      <CommentBeside
        who={who}
        {...(mine && { person: me.person.name })}
        when={when(new Date(one.createdAt), new Date())}
        text={one.text}
        state={open ? "open" : "resolved"}
        note={[
          `${sign} · ${state}`,
          one.version !== screen.version && `written on v${one.version}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        answers={one.replies.map((reply) => ({
          who: reply.personId === me.person.id ? "You" : name(reply.personId),
          text: reply.text,
        }))}
        onAnswer={(answer) =>
          void change({ answer }, "The answer to a comment")
        }
        {...(settles && { onResolve: () => void resolve(true) })}
      />
      <span className={styles.acts}>
        <Button
          variant="quiet"
          aria-label={`Show comment ${sign} on the screen`}
          onClick={() => onChoose(one.id)}
        >
          Show
        </Button>
        {open && !me.alone && (
          <PickMenu
            title="Who does this"
            trigger={
              <Button variant="quiet">
                {one.forId ? `For ${name(one.forId)}` : "Hand over"}
              </Button>
            }
            value={one.forId ?? nobody}
            options={[
              ...people
                .filter((person) => person.status === "active")
                .map((person) => ({
                  value: person.id,
                  label: person.id === me.person.id ? "You" : person.name,
                })),
              ...(one.forId ? [{ value: nobody, label: "Nobody" }] : []),
            ]}
            onPick={(id) =>
              void change(
                { forId: id === nobody ? "" : id },
                "Handing over a comment",
              ).then((kept) => {
                if (kept && id !== nobody && id !== me.person.id)
                  done(`${name(id)} does this. It is in their Inbox.`);
              })
            }
          />
        )}
        {open &&
          agent &&
          (one.forAgent ? (
            <>
              <Flag tone="info" word="For the Designer" />
              <Button
                variant="quiet"
                onClick={() =>
                  void change({ forAgent: false }, "Taking back a comment")
                }
              >
                Take it back
              </Button>
            </>
          ) : (
            <Button
              variant="quiet"
              onClick={() => {
                if (agent(one.text)) return;
                void change(
                  { forAgent: true },
                  "Giving a comment to the Designer",
                ).then((kept) => {
                  if (kept)
                    done(
                      "The Designer gets it with the next round, when changes are asked on the card.",
                    );
                });
              }}
            >
              Ask the agent to fix
            </Button>
          ))}
        {more.length > 0 && (
          <Menu
            trigger={
              <Button variant="quiet" aria-label={`More for comment ${sign}`}>
                More
              </Button>
            }
            items={more}
          />
        )}
      </span>
    </div>
  );
}
