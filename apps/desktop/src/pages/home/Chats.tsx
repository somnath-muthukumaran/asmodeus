// "Your chats": the last five, or all of them with a search.
import type { Chat } from "@asmodeus/contracts";
import { ChatRows, LinkButton, SearchField, ViewSwitch } from "@asmodeus/ui";
import { useRef, useState, useSyncExternalStore } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { ListState } from "../../parts/ListState.tsx";
import styles from "./Home.module.css";
import { removeLabel, useRemoveChat } from "./useRemoveChat.ts";
import { shortTime } from "./words.ts";

const few = 5;

const filters = {
  all: { label: "All", match: () => true, none: undefined },
  apps: {
    label: "In apps",
    match: (chat: Chat) => !!chat.appId,
    none: "No chats in an app yet.",
  },
  loose: {
    label: "Not in an app",
    match: (chat: Chat) => !chat.appId,
    none: "No chats outside an app yet.",
  },
};
type FilterKey = keyof typeof filters;

const everyHalfMinute = (changed: () => void) => {
  const timer = setInterval(changed, 30_000);
  return () => clearInterval(timer);
};

export function Chats() {
  const { go } = useParts();
  const { connection } = useSession();
  const loaded = useLoaded<Chat[]>("/chats", ["chat", "message"]);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
  // Gone from the screen before the server has said so.
  const [gone, setGone] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  useSyncExternalStore(everyHalfMinute, () => Math.floor(Date.now() / 30_000));

  const remove = useRemoveChat(
    (chat) => {
      setGone((now) => [...now, chat.id]);
      loaded.reload();
      // The row had the focus, and it is gone.
      setTimeout(() => heading.current?.focus());
    },
    (chat) => {
      setGone((now) => now.filter((id) => id !== chat.id));
      loaded.reload();
    },
  );

  const chats = loaded.data?.filter(
    (chat) => !chat.hidden && !chat.removed && !gone.includes(chat.id),
  );
  const words = search.trim().toLowerCase();
  const found = (chats ?? []).filter(
    (chat) =>
      filters[filter].match(chat) &&
      `${chat.title} ${chat.last}`.toLowerCase().includes(words),
  );
  const offline = connection.wait !== undefined;
  const now = new Date();

  return (
    <section className={styles.chats} aria-labelledby="your-chats">
      <div className={styles.chatsHead}>
        <h2 id="your-chats" ref={heading} tabIndex={-1}>
          Your chats
        </h2>
        {all && (
          <span className={styles.search}>
            <SearchField
              label="Search chats"
              value={search}
              onValueChange={setSearch}
            />
          </span>
        )}
        {!!chats?.length && (
          <ViewSwitch
            label="Show conversations"
            options={Object.entries(filters).map(([value, { label }]) => ({
              value,
              label,
            }))}
            value={filter}
            onValueChange={(value) => setFilter(value as FilterKey)}
          />
        )}
      </div>
      <ListState
        loading={loaded.loading}
        error={
          loaded.error ?? (loaded.old ? "The newest did not come." : undefined)
        }
        onRetry={loaded.reload}
        total={chats && Math.max(chats.length, 1)}
        empty={{ title: "" }}
        offline={connection.state !== "online"}
      >
        {chats?.length === 0 ? (
          <p className={styles.quiet}>
            No chats yet. Write something above to start one.
          </p>
        ) : (
          <ChatRows
            label="Your chats"
            empty={
              words
                ? `No chats match “${search.trim()}”.`
                : (filters[filter].none ?? "")
            }
            rows={(all ? found : found.slice(0, few)).map((chat) => ({
              id: chat.id,
              title: chat.title,
              line: chat.last,
              when: shortTime(chat.lastAt, now),
              onOpen: () => go(`/?chat=${encodeURIComponent(chat.id)}`),
              ...(!offline && {
                remove: {
                  label: removeLabel(chat),
                  onPress: () => remove(chat),
                },
              }),
            }))}
          />
        )}
      </ListState>
      {(all || found.length > few) && (
        <LinkButton
          className={styles.more}
          onClick={() => {
            setAll(!all);
            setSearch("");
          }}
        >
          {all ? "Show fewer" : `Show all ${found.length} chats`}
        </LinkButton>
      )}
    </section>
  );
}
