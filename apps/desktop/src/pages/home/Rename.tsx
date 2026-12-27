import type { Chat } from "@asmodeus/contracts";
import { Button, IconButton, SidePanel, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { ApiError } from "../../app/api.ts";
import { useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";
import { useParts } from "../../parts/context.ts";

export function Rename({ chat, onSaved }: { chat: Chat; onSaved: () => void }) {
  const { done } = useParts();
  const { outbox } = useSession();
  /** Set while the dialog is open. */
  const [seen, setSeen] = useState<Chat>();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!seen || busy || !name.trim()) return;
    setBusy(true);
    try {
      await outbox.change<Chat>(
        `/chats/${seen.id}`,
        { revision: seen.revision, title: name.trim() },
        "The new name",
      );
      setSeen(undefined);
      onSaved();
      done("Saved the new name.");
    } catch (reason) {
      setError(plain(reason));
      // Saving once more is then about what is there now.
      if (reason instanceof ApiError && reason.saved) {
        setSeen(reason.saved as Chat);
      }
    }
    setBusy(false);
  };

  return (
    <SidePanel
      open={!!seen}
      onOpenChange={(open) => {
        setSeen(open ? chat : undefined);
        setName(chat.title);
        setError(undefined);
      }}
      title="Rename this chat"
      description="The idea or ticket made from it keeps its own name."
      trigger={
        <IconButton icon="shaping" label="Rename chat" title="Rename chat" />
      }
      footer={
        <>
          <Button onClick={() => setSeen(undefined)}>Cancel</Button>
          <Button
            variant="main"
            busy={busy}
            disabled={!name.trim()}
            onClick={() => void save()}
          >
            Save
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label="Name"
          maxLength={200}
          value={name}
          {...(error && { error })}
          onChange={(event) => setName(event.target.value)}
        />
      </form>
    </SidePanel>
  );
}
