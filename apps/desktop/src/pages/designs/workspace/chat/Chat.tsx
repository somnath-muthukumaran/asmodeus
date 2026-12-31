// The talk with the Designer about the screens of an idea, beside the canvas.
// Everybody who sees the idea reads it. Who may change designs writes in it.
import type {
  Drawing,
  DrawingFile,
  PersonShort,
  Message as Said,
  Screen,
  ScreenPart,
} from "@asmodeus/contracts";
import {
  Button,
  Chip,
  IconButton,
  Message,
  MessageBox,
  PageState,
  TalkEvent,
  Written,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useDraft } from "../../../../lib/drafts.ts";
import { useSession } from "../../../../lib/session.ts";
import { useParts } from "../../../../parts/context.ts";
import { when } from "../../../../parts/time.tsx";
import { capital, fileStates, namesOf } from "../places.ts";
import styles from "./Chat.module.css";
import { type Designer, isBusy } from "./useDesigner.ts";

type Props = {
  ideaId: string;
  designer: Designer;
  screens: Screen[];
  people: PersonShort[];
  mayChange: boolean;
  /** Shows a state of a screen on the canvas. */
  onShow: (screenId: string, state: string) => void;
  onHide: () => void;
};

const labelOf = (state: string) =>
  fileStates.find((one) => one.value === state)?.label ?? state;

export function Chat({
  ideaId,
  designer,
  screens,
  people,
  mayChange,
  onShow,
  onHide,
}: Props) {
  const { me } = useParts();
  const { connection } = useSession();
  const draft = useDraft(me.person.id, `design-chat/${ideaId}`, "");
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const { messages, drawings, points } = designer;
  const name = namesOf(people, me.person.id);
  const now = new Date();

  const partName = (part: ScreenPart) => {
    const screen = screens.find((one) => one.id === part.screenId)?.name;
    return [
      part.text ? `“${part.text}”` : labelOf(part.fileState),
      screen ?? "A screen",
    ].join(" · ");
  };
  const own = messages.findLast(
    (one) => isBusy(one) && one.personId === me.person.id,
  );
  // What was made without a message, and what was taken back.
  const events = drawings.filter((one) => !one.messageId);
  const entries = [
    ...messages.map((said) => ({ at: said.createdAt, said })),
    ...events.map((event) => ({ at: event.createdAt, event })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const last = entries.at(-1)?.at;
  // The newest one comes into view.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [last]);

  const send = async () => {
    const text = draft.value.trim();
    if (!text) return;
    setSending(true);
    const kept = await designer.ask(text, points);
    setSending(false);
    if (!kept) return;
    draft.clear();
    designer.unpoint();
  };
  const signed = [
    ...new Set(
      points.flatMap((part) => {
        const one = screens.find(({ id }) => id === part.screenId);
        return one?.state === "signed" && !one.later?.includes(part.fileState)
          ? [one.name]
          : [];
      }),
    ),
  ];

  const undo = (one: Drawing) =>
    one.undoneById ? (
      <span className={styles.quiet}>
        {`Taken back by ${name(one.undoneById)}`}
      </span>
    ) : (
      mayChange &&
      !one.undoes && (
        <Button
          disabled={!!connection.wait}
          onClick={() => void designer.undo(one)}
        >
          Undo
        </Button>
      )
    );
  const files = (all: DrawingFile[]) =>
    all.map((one) => (
      <Button
        key={one.file}
        variant="quiet"
        title="Show on the canvas"
        disabled={!screens.some(({ id }) => id === one.screenId)}
        onClick={() => onShow(one.screenId, one.fileState)}
      >
        {`${one.name}: ${labelOf(one.fileState)}`}
      </Button>
    ));
  const lineOf = (one: Drawing) => {
    const names = [...new Set(one.files.map((file) => file.name))].join(", ");
    if (one.undoes) return `Undone. ${names}: as before.`;
    return one.personId
      ? `${capital(name(one.personId))} changed a text on ${names}.`
      : `The Designer drew ${names}.`;
  };

  return (
    <aside className={styles.chat} aria-label="Talk with the Designer">
      <header className={styles.head}>
        <div className={styles.who}>
          <h2 className={styles.title}>Designer</h2>
          <p className={styles.quiet}>Draws and changes the screens</p>
        </div>
        <IconButton icon="close" label="Hide chat" onClick={onHide} />
      </header>
      <div className={styles.talk}>
        {designer.loading ? (
          <PageState kind="loading" />
        ) : designer.error ? (
          mayChange && (
            <PageState
              kind="error"
              text={designer.error}
              action={<Button onClick={designer.reload}>Try again</Button>}
            />
          )
        ) : (
          !entries.length && (
            <p className={styles.quiet}>
              Nothing was said yet. What the Designer draws and changes stands
              here, and each step can be undone.
            </p>
          )
        )}
        {entries.map((entry) => {
          if ("event" in entry) {
            const { event } = entry;
            return (
              <div key={event.id} className={styles.group}>
                <TalkEvent time={when(new Date(event.createdAt), now)}>
                  {lineOf(event)}
                </TalkEvent>
                {!event.undoes && (
                  <div className={styles.middle}>
                    {files(event.files)}
                    {undo(event)}
                  </div>
                )}
              </div>
            );
          }
          const { said } = entry;
          const drawing = drawings.find((one) => one.id === said.drawingId);
          return (
            <div key={said.id} className={styles.group}>
              {!!said.pointsAt?.length && (
                <ul className={styles.chips} aria-label="Points at">
                  {said.pointsAt.map((part, at) => (
                    <li key={at}>
                      <Chip>{partName(part)}</Chip>
                    </li>
                  ))}
                </ul>
              )}
              <Message
                from={said.personId && !said.byApp ? "person" : "app"}
                name={
                  said.byApp
                    ? "Asmodeus"
                    : said.personId
                      ? capital(name(said.personId))
                      : "Designer"
                }
                time={when(new Date(said.createdAt), now)}
              >
                {said.personId ? said.text : <Written text={said.text} />}
              </Message>
              {drawing && (
                <div className={styles.acts}>
                  {files(drawing.files)}
                  {undo(drawing)}
                </div>
              )}
              <Step
                said={said}
                own={mayChange && said.personId === me.person.id}
                onAgain={() => void designer.again(said)}
              />
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <footer className={styles.write} data-designer="">
        {mayChange ? (
          <>
            {points.length > 0 && (
              <div className={styles.points}>
                <span className={styles.quiet}>Pointing at</span>
                {points.map((part) => (
                  <Chip
                    key={partName(part)}
                    onRemove={() => designer.unpoint(part)}
                    removeLabel={`Remove ${partName(part)}`}
                  >
                    {partName(part)}
                  </Chip>
                ))}
              </div>
            )}
            {signed.length > 0 && (
              <p className={styles.quiet}>
                {`${signed.join(", ")}: signed. A change starts the next version, and it needs a new yes.`}
              </p>
            )}
            <MessageBox
              label="Message the Designer"
              placeholder={
                points.length
                  ? "What should change?"
                  : "Ask the Designer, or point at a part of a screen first"
              }
              value={draft.value}
              onValueChange={draft.change}
              onSend={() => void send()}
              {...(own && { onStop: () => void designer.stop(own) })}
              busy={sending}
              offline={connection.state !== "online"}
            />
          </>
        ) : (
          <p className={styles.quiet}>
            You can view screens and leave comments. Editors ask the Designer
            for changes.
          </p>
        )}
      </footer>
    </aside>
  );
}

/** How far the Designer is with a message. */
function Step({
  said,
  own,
  onAgain,
}: {
  said: Said;
  own: boolean;
  onAgain: () => void;
}) {
  const { step } = said;
  if (isBusy(said))
    return (
      <Message
        from="app"
        name="Designer"
        state="writing"
        writingWord={
          step === "waiting" ? "Waits for its turn" : "Working on the screens"
        }
      />
    );
  if (step === "stopped")
    return (
      <Message
        from="app"
        name="Designer"
        actions={own ? [{ label: "Try again", onSelect: onAgain }] : []}
      >
        Stopped. No screen was changed.
      </Message>
    );
  if (step === "failed")
    return (
      <Message
        from="app"
        name="Designer"
        state="failed"
        failedWord={said.noAnswerBecause ?? "It did not work."}
        {...(own && { onRetry: onAgain })}
      />
    );
  return null;
}
