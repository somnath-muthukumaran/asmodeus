// A chat with its messages, and the ways to write in it. Sending goes through
// the outbox, so that it arrives once.
import type { Chat, Message, NewChat } from "@asmodeus/contracts";
import { useCallback } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import type { Outgoing } from "./TalkBox.tsx";

const what = "Your message";

const body = ({ text, way, attachmentIds }: Outgoing) => ({
  way,
  ...(text && { text }),
  ...(attachmentIds.length > 0 && { attachmentIds }),
});

export function useChat(chatId: string) {
  const { outbox } = useSession();
  const chat = useLoaded<Chat>(`/chats/${chatId}`, ["chat"]);
  const messages = useLoaded<Message[]>(`/chats/${chatId}/messages`, [
    "chat",
    "message",
  ]);
  return {
    chat: chat.data,
    messages: messages.data,
    loading: messages.loading,
    error: chat.error ?? messages.error,
    old: messages.old,
    reload: () => {
      chat.reload();
      messages.reload();
    },
    send: (message: Outgoing) =>
      outbox.command<Message>(`/chats/${chatId}/messages`, body(message), what),
    edit: (message: Message, text: string) =>
      outbox.change<Message>(
        `/messages/${message.id}`,
        { revision: message.revision, text },
        "Your change",
      ),
  };
}

/** Begins a chat with its first message. Without `appId` it is outside apps. */
export function useStartChat() {
  const { outbox } = useSession();
  return useCallback(
    (message: Outgoing & Pick<NewChat, "appId">) =>
      outbox.command<Chat>(
        "/chats",
        {
          ...body(message),
          ...(message.appId && { appId: message.appId }),
        },
        what,
      ),
    [outbox],
  );
}
