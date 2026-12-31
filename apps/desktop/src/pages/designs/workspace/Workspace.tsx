// The design workspace: the screens of a ticket, an idea or a flow, one at a
// time, with their states, comments and the yes.
import type { Designs, PersonShort } from "@asmodeus/contracts";
import { Button, PageHead, PageState } from "@asmodeus/ui";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import listStyles from "../../tickets/Tickets.module.css";
import { draws, stateWords } from "../rows.ts";
import { Chat } from "./chat/Chat.tsx";
import { type Designer, isBusy, useDesigner } from "./chat/useDesigner.ts";
import { type Shown, shownAt } from "./places.ts";
import { Viewer } from "./Viewer.tsx";
import styles from "./Workspace.module.css";

/** The idea that the Designer draws for here. */
function ideaBehind(
  designs: Designs | undefined,
  shown: Shown | undefined,
  screenId: string | undefined,
) {
  const item =
    shown?.item ??
    designs?.items.find((one) =>
      one.screens.some((row) => screenId && row.screenId === screenId),
    );
  return item?.itemKind === "idea" ? item.itemId : item?.ideaId;
}

/** The designs, with the talk about them at the left as long as it is open. */
function WithDesigner({
  ideaId,
  open,
  children,
  ...talk
}: {
  ideaId: string;
  open: boolean;
  children: (designer: Designer) => ReactNode;
} & Omit<ComponentProps<typeof Chat>, "designer">) {
  const designer = useDesigner(ideaId);
  return (
    <>
      {open && <Chat ideaId={ideaId} designer={designer} {...talk} />}
      {children(designer)}
    </>
  );
}

export function Workspace() {
  const { me, address, go, back } = useParts();
  const { connection } = useSession();
  const designs = useLoaded<Designs>("/designs", [
    "screen",
    "idea",
    "ticket",
    "document",
    "decision",
    "job",
  ]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const [path = "", text = ""] = address.split("?", 2);
  const query = new URLSearchParams(text);
  const shown = designs.data && shownAt(designs.data, query);
  const wanted = query.get("screen") ?? query.get("file");
  const place =
    shown?.places.find((one) => one.id === wanted) ??
    shown?.places.find((one) => one.screen) ??
    shown?.places[0];
  const failed = designs.error ?? people.error;
  const [talks, setTalks] = useState(true);
  const mayChange = draws(me);
  const ideaId = ideaBehind(designs.data, shown, place?.screen?.id);

  const open = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(text);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    go(`${path}?${next}`, true);
  };
  const choose = (id: string) =>
    open({ [query.get("file") ? "file" : "screen"]: id, state: undefined });

  const kind = failed
    ? "error"
    : !designs.data || !people.data
      ? "loading"
      : connection.state !== "online"
        ? "offline"
        : mayChange
          ? undefined
          : "view_only";
  const canvas = (designer?: Designer) => (
    <div className={styles.body}>
      <PageState
        kind={kind}
        {...(failed && {
          text: failed,
          action: (
            <Button
              onClick={() => {
                designs.reload();
                people.reload();
              }}
            >
              Try again
            </Button>
          ),
        })}
        {...(kind === "view_only" && {
          text: "You can look at the screens and comment on them. Changing them needs another role.",
        })}
      >
        {!shown ? (
          <PageState
            kind="empty"
            title="These screens are not there"
            text="They were moved or deleted, or your role does not see them."
            action={
              <Button onClick={() => go("/designs")}>Open Designs</Button>
            }
          />
        ) : !place ? (
          <PageState
            kind="empty"
            title="No screens yet"
            text={
              shown.item?.drawing
                ? "The Designer is drawing. The first screen shows up here."
                : "The Designer draws them once it is clear which screens change."
            }
          />
        ) : (
          <div className={styles.work}>
            <nav className={styles.list} aria-label="Screens">
              {shown.places.map((one) => {
                const { tone, word } =
                  stateWords[one.screen ? one.state : "no_file"];
                return (
                  <button
                    key={one.id}
                    type="button"
                    className={styles.entry}
                    aria-current={one === place ? "true" : undefined}
                    onClick={() => choose(one.id)}
                  >
                    <span className={styles.name}>{one.name}</span>
                    <span className={styles.state} data-tone={tone}>
                      {word}
                    </span>
                  </button>
                );
              })}
            </nav>
            {place.screen ? (
              <Viewer
                key={place.screen.id}
                id={place.screen.id}
                file={query.get("state") ?? "main"}
                comment={query.get("comment") ?? undefined}
                people={people.data ?? []}
                all={designs.data?.screens ?? []}
                designer={designer}
                onOpen={open}
              />
            ) : (
              <PageState
                kind="empty"
                title={`${place.name} has no file yet`}
                text={
                  shown.item?.drawing || designer?.messages.some(isBusy)
                    ? "The Designer is drawing."
                    : "It appears here as soon as an HTML file with this name stands in docs/design."
                }
                {...(designer &&
                  mayChange &&
                  !shown.item?.drawing &&
                  !designer.messages.some(isBusy) && {
                    action: (
                      <Button
                        disabled={!!connection.wait}
                        onClick={() =>
                          void designer.ask(`Draw ${place.name}.`, [])
                        }
                      >
                        Ask the agent to draw it
                      </Button>
                    ),
                  })}
              />
            )}
          </div>
        )}
      </PageState>
    </div>
  );
  return (
    <div className={listStyles.page}>
      <PageHead
        title={shown?.title ?? "Design workspace"}
        {...(shown && { text: shown.note })}
        {...(back && { back })}
        {...(ideaId &&
          !talks && {
            actions: <Button onClick={() => setTalks(true)}>Show chat</Button>,
          })}
      />
      <div className={styles.room}>
        {ideaId && !failed ? (
          <WithDesigner
            key={ideaId}
            ideaId={ideaId}
            open={talks}
            screens={designs.data?.screens ?? []}
            people={people.data ?? []}
            mayChange={mayChange}
            onShow={(screenId, state) => {
              const row = shown?.places.find(
                (one) => one.screen?.id === screenId,
              );
              if (row)
                open({
                  [query.get("file") ? "file" : "screen"]: row.id,
                  state: state === "main" ? undefined : state,
                });
              else go(`/designs/workspace?file=${screenId}&state=${state}`);
            }}
            onHide={() => setTalks(false)}
          >
            {canvas}
          </WithDesigner>
        ) : (
          canvas()
        )}
      </div>
    </div>
  );
}
