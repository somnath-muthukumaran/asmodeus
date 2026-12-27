// The start page, and one chat at `/?chat=<id>`.
import { useParts } from "../../parts/context.ts";
import { ChatPage } from "./ChatPage.tsx";
import { Start } from "./Start.tsx";

export function Home() {
  const query = new URLSearchParams(useParts().address.split("?", 2)[1]);
  const chat = query.get("chat");
  return chat ? (
    <ChatPage key={chat} id={chat} />
  ) : (
    <Start fresh={query.has("new")} />
  );
}
