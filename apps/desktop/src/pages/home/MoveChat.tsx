// A private chat moves to an app. It asks first, because this cannot be taken
// back.
import type { AppShort, Chat } from "@asmodeus/contracts";
import { Button, Choice, Icon } from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { FormDialog } from "../../parts/FormDialog.tsx";
import styles from "./Home.module.css";

/** More apps than this are a choice, not a row of buttons. */
const row = 5;

export function useMove(chat: Chat, messages: number, moved: () => void) {
  const { me, ask } = useParts();
  const { outbox } = useSession();
  return (app: AppShort) => {
    const all = messages === 1 ? "every message" : `all ${messages} messages`;
    ask({
      title: `Move this chat to ${app.name}?`,
      text: me.alone
        ? `It belongs to ${app.name} from then on, with ${all} and the files in it. This cannot be taken back.`
        : `Everybody in ${app.name} can read it from then on, ${all} and the files in it. It cannot be made private again.`,
      confirmLabel: "Move the chat",
      run: async () => {
        await outbox.command<Chat>(
          `/chats/${chat.id}/move`,
          { appId: app.id },
          "Moving the chat",
        );
        moved();
      },
    });
  };
}

export function AppButtons({
  apps,
  onPick,
}: {
  apps: AppShort[];
  onPick: (app: AppShort) => void;
}) {
  const [chosen, setChosen] = useState("");
  if (apps.length <= row) {
    return (
      <span className={styles.apps}>
        {apps.map((app) => (
          <Button key={app.id} onClick={() => onPick(app)}>
            {app.name}
          </Button>
        ))}
      </span>
    );
  }
  const app = apps.find((one) => one.id === chosen);
  return (
    <div className={styles.apps}>
      <Choice
        label="App"
        options={apps.map((one) => ({ value: one.id, label: one.name }))}
        value={chosen}
        onValueChange={setChosen}
      />
      <Button disabled={!app} onClick={() => app && onPick(app)}>
        Move there
      </Button>
    </div>
  );
}

const why =
  "Move this chat to an app, so it can create ideas and tickets there";

export function MoveButton({
  apps,
  onPick,
}: {
  apps: AppShort[];
  onPick: (app: AppShort) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const only = apps.length === 1 ? apps[0] : undefined;
  return (
    <>
      <Button
        ref={button}
        title={why}
        onClick={() => (only ? onPick(only) : setOpen(true))}
      >
        <Icon name="plus" />
        Move to an app
      </Button>
      {open && (
        <FormDialog
          title="Move this chat to an app"
          description="So it can create ideas and tickets there."
          onClose={() => setOpen(false)}
        >
          {(close) => (
            <div className={styles.apps}>
              <AppButtons
                apps={apps}
                onPick={(app) => {
                  close();
                  // Once the dialog is gone, so that the question knows where
                  // the focus returns to.
                  setTimeout(() => {
                    button.current?.focus();
                    onPick(app);
                  });
                }}
              />
              <Button onClick={close}>Cancel</Button>
            </div>
          )}
        </FormDialog>
      )}
    </>
  );
}
