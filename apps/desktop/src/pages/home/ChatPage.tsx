// One chat of the person: its messages and the box to reply.
import { Button, Chip, Icon, IconButton, PageState, Path } from "@asmodeus/ui";
import { useEffect, useRef } from "react";
import { useSession } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { Talk } from "../../parts/message-box/Talk.tsx";
import { TalkBox } from "../../parts/message-box/TalkBox.tsx";
import { useChat } from "../../parts/message-box/useChat.ts";
import { BackButton } from "./BackButton.tsx";
import { focusBox } from "./focus.ts";
import styles from "./Home.module.css";
import { Rename } from "./Rename.tsx";
import { removeLabel, useRemoveChat } from "./useRemoveChat.ts";

export function ChatPage({ id }: { id: string }) {
  const { me, go } = useParts();
  const { connection } = useSession();
  const { appOf, open } = useApps();
  const { chat, messages, error, old, reload, send, edit } = useChat(
    encodeURIComponent(id),
  );
  const remove = useRemoveChat(() => go("/?new", true));
  const box = useRef<HTMLDivElement>(null);

  // A chat of somebody else is as unknown as one that is not there.
  const own = chat?.personId === me.person.id && !chat.removed;
  const ready = own && !!messages;
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => focusBox(box.current));
    return () => clearTimeout(timer);
  }, [ready]);

  const home = <Button onClick={() => go("/")}>Back to Home</Button>;
  if (!ready) {
    const away = connection.state !== "online";
    const unknown = (!!chat && !own) || (!!error && !away);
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
                {home}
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

  const app = appOf(chat.appId);
  const last = messages.at(-1);
  const offline = connection.wait !== undefined;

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
          {!offline && <Rename chat={chat} onSaved={reload} />}
        </div>
        <Button onClick={() => go("/?new")}>
          <Icon name="plus" />
          New chat
        </Button>
        {!offline && !chat.hidden && (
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
      <div className={styles.talk}>
        <Talk messages={messages} onEdit={edit} />
        {last?.personId && (
          <p className={styles.saved} role="status">
            Your message is saved. Nobody answers here yet.
          </p>
        )}
        <div className={styles.reply} ref={box}>
          <TalkBox
            place={`chat/${chat.id}`}
            label="Reply to Asmodeus"
            placeholder="Reply to Asmodeus"
            attachTo={{ kind: "person", id: me.person.id }}
            loose={!chat.appId}
            inApp={app && <Chip>in {app.name}</Chip>}
            onSend={send}
          />
        </div>
      </div>
    </div>
  );
}
