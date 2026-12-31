// One chat: its messages, how they were understood, and the box to reply. A
// chat of somebody else that was moved to an app is read here, and nothing more.
import type { Chat, Message, PersonShort } from "@asmodeus/contracts";
import { Button, Chip, Icon, IconButton, PageState, Path } from "@asmodeus/ui";
import { type RefObject, useEffect, useRef } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { useFirstWork } from "../../parts/first-work/FirstWork.tsx";
import { Talk } from "../../parts/message-box/Talk.tsx";
import { TalkBox } from "../../parts/message-box/TalkBox.tsx";
import { useChat } from "../../parts/message-box/useChat.ts";
import { BackButton } from "./BackButton.tsx";
import { focusBox, startInBox } from "./focus.ts";
import styles from "./Home.module.css";
import { AppButtons, MoveButton, useMove } from "./MoveChat.tsx";
import { Reading } from "./Reading.tsx";
import { Rename } from "./Rename.tsx";
import { removeLabel, useRemoveChat } from "./useRemoveChat.ts";
import { useStop } from "./useStop.ts";
import { Wishes } from "./Wishes.tsx";

/**
 * Without what was understood from a message that was changed since, and thrown
 * away with that.
 */
function current(messages: Message[]) {
  const edited = new Map(messages.map((m) => [m.id, m.editedAt]));
  return messages.filter((m) => {
    const at = edited.get(m.answersId ?? "");
    return !(
      at &&
      m.wishes?.length &&
      m.wishes.every((w) => w.state === "thrown") &&
      m.createdAt < at
    );
  });
}

export function ChatPage({ id }: { id: string }) {
  const { me, go } = useParts();
  const { connection } = useSession();
  const loaded = useChat(encodeURIComponent(id));
  const { chat, messages, error, reload } = loaded;
  const box = useRef<HTMLDivElement>(null);

  // A chat of somebody else is as unknown as one that is not there, unless it
  // was moved to an app.
  const own = chat?.personId === me.person.id;
  const seen = !!chat && !chat.removed && (own || !!chat.shared);
  const ready = seen && !!messages;
  useEffect(() => {
    if (!ready || !own) return;
    const timer = setTimeout(() => startInBox(box.current));
    return () => clearTimeout(timer);
  }, [ready, own]);

  if (ready) {
    return (
      <Thread {...loaded} chat={chat} messages={messages} own={own} box={box} />
    );
  }

  const away = connection.state !== "online";
  const unknown = (!!chat && !seen) || (!!error && !away);
  return (
    <div className={styles.missing}>
      <h1 className={styles.spoken} tabIndex={-1}>
        Chat
      </h1>
      {unknown || error ? (
        <PageState
          kind="error"
          title={unknown ? "This chat is not here" : "This did not load"}
          text={
            unknown ? "It may be gone, or you may not see it." : (error ?? "")
          }
          action={
            <span className={styles.shortcuts}>
              <Button onClick={() => go("/")}>Back to Home</Button>
              <Button onClick={reload}>Try again</Button>
            </span>
          }
        />
      ) : (
        <PageState kind="loading" />
      )}
    </div>
  );
}

type ThreadProps = Omit<ReturnType<typeof useChat>, "chat" | "messages"> & {
  chat: Chat;
  messages: Message[];
  own: boolean;
  box: RefObject<HTMLDivElement | null>;
};

function Thread({
  chat,
  messages: all,
  own,
  box,
  old,
  reload,
  send,
  edit,
}: ThreadProps) {
  const { me, go } = useParts();
  const { connection } = useSession();
  const { apps, appOf, open } = useApps();
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data;
  const remove = useRemoveChat(() => go("/?new", true));
  const move = useMove(chat, all.length, () => {
    reload();
    // The button that was pressed goes away. After the question has closed.
    setTimeout(() => focusBox(box.current));
  });

  const app = appOf(chat.appId);
  const first = useFirstWork();
  const offline = connection.wait !== undefined;
  const by =
    people?.find((p) => p.id === chat.personId)?.name ?? "somebody else";
  const messages = current(all);
  const stop = useStop(messages, reload);

  // What stands under a message: its cards, and how far its answer is. The
  // latter comes after what was already said in answer.
  const lastAnswer = new Map(
    messages.flatMap((m) => (m.answersId ? [[m.answersId, m.id]] : [])),
  );
  const reading = new Map(
    messages
      .filter((m) => m.personId && m.step && m.step !== "done")
      .map((m) => [lastAnswer.get(m.id) ?? m.id, m]),
  );
  const asked = chat.appId
    ? undefined
    : messages.findLast((m) => m.wishes?.some((w) => w.state === "open"))?.id;

  const below = (message: Message) => {
    const at = reading.get(message.id);
    return (
      <>
        {!!message.wishes?.length && (
          <Wishes
            message={message}
            reload={reload}
            chat={chat}
            app={app}
            own={own}
            by={by}
          />
        )}
        {message.id === asked && own && apps.length > 0 && (
          <div className={styles.under}>
            <p className={styles.note}>Which app is it about?</p>
            <AppButtons apps={apps} onPick={move} />
          </div>
        )}
        {at && (
          <Reading message={at} appId={chat.appId} own={own} reload={reload} />
        )}
      </>
    );
  };

  return (
    <div className={styles.thread}>
      <header className={styles.head}>
        <BackButton />
        <h1 className={styles.spoken} tabIndex={-1}>
          {chat.title}
        </h1>
        <div className={styles.path}>
          <Path
            steps={[
              { label: "Home", onClick: () => go("/") },
              ...(chat.appId
                ? [
                    {
                      label: app?.name ?? "An app",
                      // Home with this app open in the sidebar.
                      onClick: () => {
                        open(chat.appId);
                        go("/");
                      },
                    },
                  ]
                : []),
              { label: chat.title },
            ]}
          />
          {own && !offline && <Rename chat={chat} onSaved={reload} />}
        </div>
        {own && !offline && !chat.appId && apps.length > 0 && (
          <MoveButton apps={apps} onPick={move} />
        )}
        <Button onClick={() => go("/?new")}>
          <Icon name="plus" />
          New chat
        </Button>
        {own && !offline && !chat.hidden && (
          <IconButton
            icon="trash"
            label={removeLabel(chat)}
            title={removeLabel(chat)}
            onClick={() => remove(chat)}
          />
        )}
      </header>
      {(old || connection.state !== "online") && (
        <PageState
          kind="offline"
          {...(connection.state === "online" && { title: "Not up to date" })}
          text="You see what was loaded last."
          action={old && <Button onClick={reload}>Try again</Button>}
        />
      )}
      {!own && (
        <p className={styles.banner}>View only. This chat belongs to {by}.</p>
      )}
      {chat.shared && app && (
        <p className={styles.banner}>
          Moved to {app.name} by {own ? me.person.name : by} · the whole chat
          went with it
        </p>
      )}
      <div className={styles.talk}>
        <Talk
          messages={messages}
          {...(people && { people })}
          {...(own && { onEdit: edit })}
          below={below}
        />
        {own && (
          <div className={styles.reply} ref={box}>
            <TalkBox
              place={`chat/${chat.id}`}
              label="Reply to Asmodeus"
              placeholder="Reply to Asmodeus"
              attachTo={{ kind: "person", id: me.person.id }}
              loose={!chat.appId}
              inApp={app && <Chip>in {app.name}</Chip>}
              onSend={send}
              {...stop}
              {...(chat.appId && {
                before: () => first.ready(chat.appId),
              })}
            />
            {first.dialog}
          </div>
        )}
      </div>
    </div>
  );
}
