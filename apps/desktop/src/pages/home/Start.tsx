// The start page: one box to ask, start or report anything.
import { type Counts, may } from "@asmodeus/contracts";
import { Button, Icon, NoticeLink } from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { useFirstWork } from "../../parts/first-work/FirstWork.tsx";
import { TalkBox } from "../../parts/message-box/TalkBox.tsx";
import { useStartChat } from "../../parts/message-box/useChat.ts";
import { AppChip } from "./AppChip.tsx";
import { BackButton } from "./BackButton.tsx";
import { Chats } from "./Chats.tsx";
import { focusBox } from "./focus.ts";
import styles from "./Home.module.css";
import { TechnicalQuestion } from "./TechnicalQuestion.tsx";
import { WithYou } from "./WithYou.tsx";
import { greeting, question, shortcuts, waiting } from "./words.ts";

const place = "home";
const starts = shortcuts.map((one) => one.start);

type Kept = { text: string; way: object };
const noDraft: Kept = { text: "", way: {} };

/**
 * Puts a start into the draft of the box, unless the person has written
 * something there. The box is then made anew, and reads it.
 */
function Fill({
  text,
  onDone,
}: {
  text: string;
  onDone: (written: boolean) => void;
}) {
  const draft = useDraft(useParts().me.person.id, place, noDraft);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const now = draft.value.text;
    const free = !now.trim() || starts.includes(now);
    if (free) draft.change({ ...draft.value, text });
    onDone(free);
  });
  return null;
}

export function Start({ fresh }: { fresh: boolean }) {
  const { me, go } = useParts();
  const counts = useLoaded<Counts>("/counts", ["decision", "job", "stage_run"]);
  const { apps, app: open } = useApps();
  const start = useStartChat();
  const first = useFirstWork();
  const box = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  const [filling, setFilling] = useState<string>();

  // The choice holds until another app is opened in the sidebar.
  const under = open?.id ?? "";
  const choice = useDraft<{ under: string; app: string } | null>(
    me.person.id,
    "home/app",
    null,
  );
  const chosen =
    choice.value?.under === under ? choice.value.app : (open?.id ?? "");
  const app = apps.find((one) => one.id === chosen);

  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // From the button New. Later than the frame, which focuses the title.
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => {
      focusBox(box.current);
      go("/", true);
    });
    return () => clearTimeout(timer);
  }, [fresh, go]);

  useEffect(() => {
    if (round) focusBox(box.current);
  }, [round]);

  const decisions = counts.data?.decisions ?? 0;

  return (
    <div className={styles.start}>
      <BackButton />
      <div className={styles.column}>
        <header className={styles.greeting}>
          <h1 tabIndex={-1}>{greeting(new Date(), me.person.name)}</h1>
          <p>
            Ask anything, or describe what you want built or changed. Asmodeus
            works out where it goes.
          </p>
          {may(me, "running", "view") && <WithYou />}
          {decisions > 0 && (
            <NoticeLink onPress={() => go("/inbox")}>
              {waiting(decisions)}
            </NoticeLink>
          )}
        </header>
        <div ref={box}>
          <TalkBox
            key={round}
            place={place}
            label={question}
            placeholder={question}
            attachTo={{ kind: "person", id: me.person.id }}
            loose={!app}
            {...(app && {
              before: () => first.ready(app.id),
            })}
            inApp={
              <AppChip
                apps={apps}
                app={app}
                onPick={(id) => choice.change({ under, app: id })}
              />
            }
            onSend={(message) =>
              start({ ...message, ...(app && { appId: app.id }) }).then(
                (chat) => {
                  choice.clear();
                  if (here.current) go(`/?chat=${chat.id}`);
                },
              )
            }
          />
        </div>
        {first.dialog}
        <TechnicalQuestion onAnswer={() => focusBox(box.current)} />
        <div className={styles.shortcuts}>
          {shortcuts.map((one) => (
            <Button key={one.label} onClick={() => setFilling(one.start)}>
              <Icon name={one.icon} />
              {one.label}
            </Button>
          ))}
        </div>
        {filling !== undefined && (
          <Fill
            text={filling}
            onDone={(written) => {
              setFilling(undefined);
              if (written) setRound((n) => n + 1);
              else focusBox(box.current);
            }}
          />
        )}
        <Chats />
      </div>
    </div>
  );
}
