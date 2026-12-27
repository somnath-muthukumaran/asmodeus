// A private chat is deleted after asking. One in an app is only taken off the
// list, which can be undone.
import type { Chat } from "@asmodeus/contracts";
import { useRef } from "react";
import { useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";
import { useParts } from "../../parts/context.ts";

export const removeLabel = (chat: Chat) =>
  chat.appId
    ? `Remove “${chat.title}” from this list`
    : `Delete “${chat.title}”`;

export function useRemoveChat(
  gone: (chat: Chat) => void,
  back: (chat: Chat) => void = () => {},
) {
  const { ask, done } = useParts();
  const { api, outbox } = useSession();
  const busy = useRef(new Set<string>());

  const takeOff = async (chat: Chat) => {
    if (busy.current.has(chat.id)) return;
    busy.current.add(chat.id);
    const hide = (revision: number, hidden: boolean) =>
      outbox.change<Chat>(
        `/chats/${chat.id}`,
        { revision, hidden },
        "Your chat",
      );
    try {
      const saved = await hide(chat.revision, true);
      gone(chat);
      done(
        `Removed “${chat.title}” from this list. The work itself does not change.`,
        async () => {
          await hide(saved.revision, false);
          back(chat);
        },
      );
    } catch (reason) {
      done(plain(reason));
    }
    busy.current.delete(chat.id);
  };

  return (chat: Chat) => {
    if (chat.appId) return void takeOff(chat);
    ask({
      title: "Delete this chat?",
      text: `“${chat.title}”, its messages and its files are deleted. This cannot be undone.`,
      confirmLabel: "Delete",
      danger: true,
      run: async () => {
        await api.request(`/chats/${chat.id}`, { method: "DELETE" });
        gone(chat);
        done(`Deleted “${chat.title}”.`);
      },
    });
  };
}
