// The page of one idea: its head, the tabs and the panel beside them.
import {
  type Designs,
  type Document,
  type Idea,
  type IdeasProgress,
  type Inbox,
  type ItemConversation,
  may,
  type PersonShort,
  type Release,
  type RunList,
  type StageRun,
  type Ticket,
} from "@asmodeus/contracts";
import {
  Button,
  EmptyState,
  IconButton,
  LinkButton,
  PageState,
  Tabs,
} from "@asmodeus/ui";
import { useState } from "react";
import { pages, sees } from "../../../app/pages.ts";
import { whoCan } from "../../../app/words.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { counts } from "../../../parts/decision/Counting.tsx";
import { WaitsForYes } from "../../../parts/first-work/FirstWork.tsx";
import { ViewOptions } from "../../../parts/ViewOptions.tsx";
import { useView } from "../../../parts/view.ts";
import { BackButton } from "../../home/BackButton.tsx";
import { Asked, type Loaded } from "../../tickets/ticket/Asked.tsx";
import { Conversation } from "../../tickets/ticket/Conversation.tsx";
import { Documents, Reader } from "../../tickets/ticket/Documents.tsx";
import { mineOf, openCards } from "../../tickets/ticket/facts.ts";
import styles from "../../tickets/ticket/Ticket.module.css";
import { Actions as Beginning } from "../Actions.tsx";
import { useCommands as useBeginning } from "../commands.tsx";
import { ScreenMap } from "../map/ScreenMap.tsx";
import { Bring } from "../requirements/Bring.tsx";
import { Drafting } from "../requirements/Drafting.tsx";
import { Requirements } from "../requirements/Requirements.tsx";
import { itemsOf } from "../rows.ts";
import { coverageOf, pointsOf } from "../split/rows.ts";
import { Coverage, Split } from "../split/Split.tsx";
import { Actions, useCommands } from "./Actions.tsx";
import {
  isOver,
  isProposed,
  peopleOf,
  rowsOf,
  stagesOf,
  stopsWith,
  summaryOf,
  type Tab,
  ticketsOf,
} from "./facts.ts";
import { Head } from "./Head.tsx";
import { Nothing, Screens, Tickets } from "./Lists.tsx";
import { Overview } from "./Overview.tsx";
import { Side } from "./Side.tsx";
import { ViewOnly } from "./ViewOnly.tsx";

const none: never[] = [];

const tabs: Tab[] = [
  "conversation",
  "overview",
  "requirements",
  "map",
  "screens",
  "documents",
  "tickets",
];

export function IdeaPage() {
  const { me, address, go } = useParts();
  const ideas = useLoaded<Idea[]>("/ideas", ["idea", "decision", "cost_line"]);
  const number = decodeURIComponent(
    (address.split("?", 1)[0] ?? "").split("/")[2] ?? "",
  );
  const idea = ideas.data?.find((one) => one.number === number);
  const seen = (path: string) => {
    const page = pages.find((p) => p.path === path);
    return !!page && sees(me, page);
  };

  if (!idea || idea.state === "draft") {
    return (
      <div className={styles.lone}>
        <BackButton />
        <h1 className={styles.spoken} tabIndex={-1}>
          {number}
        </h1>
        {ideas.loading ? (
          <PageState kind="loading" />
        ) : ideas.error ? (
          <PageState
            kind="error"
            text={ideas.error}
            action={<Button onClick={ideas.reload}>Try again</Button>}
          />
        ) : (
          <EmptyState
            title={
              idea ? "This is still your draft" : "No idea has this number"
            }
            text={
              idea
                ? "Nobody else sees it. Go on writing it in Ideas, under New."
                : `There is no idea ${number}, or you cannot see it.`
            }
            action={<Button onClick={() => go("/ideas")}>Open Ideas</Button>}
          />
        )}
      </div>
    );
  }

  return (
    <Asked<Ticket[]>
      key={idea.id}
      when={seen("/tickets")}
      path="/tickets"
      kinds={["ticket"]}
    >
      {(tickets) => (
        <Asked<Release[]>
          when={seen("/releases")}
          path="/releases"
          kinds={["release"]}
        >
          {(releases) => (
            <Asked<RunList>
              when={may(me, "running", "view")}
              path="/runs"
              kinds={["job", "stage_run", "decision", "idea", "ticket"]}
            >
              {(runs) => (
                <Full
                  idea={idea}
                  ideas={ideas}
                  tickets={tickets}
                  releases={releases}
                  runs={runs}
                />
              )}
            </Asked>
          )}
        </Asked>
      )}
    </Asked>
  );
}

function Full({
  idea,
  ideas,
  tickets,
  releases,
  runs,
}: {
  idea: Idea;
  ideas: NonNullable<Loaded<Idea[]>>;
  tickets: Loaded<Ticket[]>;
  releases: Loaded<Release[]>;
  runs: Loaded<RunList>;
}) {
  const { me, address, go } = useParts();
  const { connection } = useSession();
  const { appOf } = useApps();
  const of = `itemKind=idea&itemId=${idea.id}`;
  const progress = useLoaded<IdeasProgress>("/idea-progress", [
    "idea",
    "stage_run",
    "job",
  ]);
  const inbox = useLoaded<Inbox>("/inbox", ["decision", "idea", "ticket"]);
  const people =
    useLoaded<PersonShort[]>("/people", ["person"]).data ?? (none as []);
  const stageRuns = useLoaded<StageRun[]>(`/stage-runs?${of}`, ["stage_run"]);
  const documents = useLoaded<Document[]>(`/documents?${of}`, [
    "document",
    "decision",
    "stage_run",
  ]);
  const talk = useLoaded<ItemConversation>(`/ideas/${idea.id}/conversation`, [
    "message",
    "chat",
    "job",
    "stage_run",
    "decision",
    "idea",
  ]);
  const view = useView({});
  const [panel, setPanel] = useState(true);
  const [bringing, setBringing] = useState(false);
  /** The last whole version instead of the one that is being written. */
  const [whole, setWhole] = useState(false);
  /** The decision to bring into view. A new object each time. */
  const [aim, setAim] = useState<{ card: string }>();

  const reload = () => {
    for (const one of [ideas, talk, progress, inbox, stageRuns, documents]) {
      one.reload();
    }
  };
  const commands = useCommands(idea, reload);
  const beginning = useBeginning([...people], reload);

  const asked = new URLSearchParams(address.split("?", 2)[1] ?? "").get("tab");
  const tab = tabs.find((one) => one === asked) ?? "overview";
  // Back leaves the idea, and does not step through its tabs.
  const show = (next: Tab) => {
    const query = new URLSearchParams(location.search);
    if (next === "overview") query.delete("tab");
    else query.set("tab", next);
    const text = query.toString();
    go(`${location.pathname}${text && `?${text}`}`, true);
  };

  const now = new Date();
  const [item] = itemsOf(
    {
      ideas: [idea],
      progress: progress.data?.ideas ?? none,
      cards: inbox.data?.cards ?? none,
      people: [...people],
      tickets: tickets?.data,
      releases: releases?.data,
    },
    { me: me.person.id, now, alone: me.alone, archived: true },
  );
  if (!item) return null;

  const entries = talk.data?.entries ?? none;
  const cards = (inbox.data?.cards ?? none).filter(
    (card) => card.item.id === idea.id,
  );
  const open = openCards(cards);
  const mine = mineOf(cards, me.person.id);
  const read = documents.data ?? none;
  const rows = rowsOf(read);
  const own = ticketsOf(idea, tickets?.data ?? none);
  const stages = stagesOf(idea, stageRuns.data ?? none, read, cards);
  const working = (runs?.data?.runs ?? none).filter(
    (run) => run.itemId === idea.id,
  );
  const names = { me: me.person.id, alone: me.alone, people: [...people] };
  const maySteer = may(me, "running", "edit", idea.ownerId);
  const paused = idea.flags.some((flag) => flag.kind === "paused");
  const goals = [
    ...new Set(
      (ideas.data ?? none).flatMap((one) =>
        one.goal && one.appId === idea.appId ? [one.goal] : [],
      ),
    ),
  ];
  const all = [ideas, talk, progress, inbox, stageRuns, documents];
  const failed = all.map((one) => one.error).find(Boolean);
  const loading = all.some((one) => one.loading);
  const designs = pages.find((p) => p.path === "/designs/workspace");
  const byType = (type: Document["type"]) => read.find((d) => d.type === type);

  /** A decision, also about one document: open, or it can still be taken back. */
  const cardOf = (kind: "what" | "look" | "plan_price", one?: Document) =>
    cards.find(
      (card) =>
        (open.includes(card) || counts(card.decision)) &&
        card.decision.kind === kind &&
        (!one || card.decision.versions.some((v) => v.documentId === one.id)),
    );
  const prd = stages.find((one) => one.key === "prd");
  const mapped = stages.find((one) => one.key === "map");
  const slicing = stages.find((one) => one.key === "slicing");
  const stuck = open.some((card) => card.decision.kind === "stuck");
  const writing = (stageRuns.data ?? none).find(
    (run) =>
      run.stage === "prd" &&
      !run.sentBack &&
      ["waiting", "running"].includes(run.state),
  );
  const mayBring = may(me, "ideas", "edit", idea.ownerId) && !isOver(idea);
  const document = (
    type: "requirements" | "screen_map",
    title: string,
    text: string,
  ) => {
    // A small change has its note instead of requirements.
    const one =
      byType(type) ?? (type === "requirements" ? byType("note") : undefined);
    if (type === "requirements" && writing?.draft && !(one && whole))
      return (
        <Drafting
          draft={writing.draft}
          version={(one?.version ?? 0) + (one?.state === "writing" ? 0 : 1)}
          state={stuck ? "failed" : paused ? "stopped" : "writing"}
          reason={
            stuck
              ? "The agent is stuck. Decide in the conversation."
              : undefined
          }
          end={
            one && (
              <Button onClick={() => setWhole(true)}>
                Show v{one.version}
              </Button>
            )
          }
          onStop={maySteer ? commands.pause : undefined}
          onResume={maySteer ? commands.resume : undefined}
        />
      );
    return one?.type === "requirements" ? (
      <Requirements
        key={one.id}
        idea={idea}
        document={one}
        card={cardOf("what", one)}
        people={[...people]}
        mayChange={may(me, "ideas", "edit", idea.ownerId)}
        maySteer={maySteer}
        end={
          writing?.draft && (
            <Button onClick={() => setWhole(false)}>
              Show what is being written
            </Button>
          )
        }
        at={
          stuck
            ? "The agent is stuck. Decide in the conversation."
            : prd?.state === "now" && !prd.waits
              ? prd.line
              : undefined
        }
        who={`${whoCan(me.access, "ideas", "edit")} can edit it.`}
        reload={reload}
      />
    ) : one?.type === "screen_map" ? (
      <ScreenMap
        key={one.id}
        idea={idea}
        document={one}
        card={cardOf("look", one)}
        people={[...people]}
        mayChange={may(me, "ideas", "edit", idea.ownerId)}
        at={
          mapped?.state === "now" && !mapped.waits
            ? `${one.version > 1 || one.state !== "writing" ? "Being changed. " : ""}${mapped.line}`
            : undefined
        }
        reload={reload}
      />
    ) : one ? (
      <Reader key={one.id} document={one} />
    ) : type === "requirements" && prd?.state === "next" && mayBring ? (
      <EmptyState
        title={title}
        text={text}
        action={
          <Button onClick={() => setBringing(true)}>Bring your own</Button>
        }
      />
    ) : (
      <Nothing
        title={title}
        text={
          type === "requirements" && prd?.state === "now"
            ? `${prd.line}. You can follow it in the conversation.`
            : text
        }
      />
    );
  };

  return (
    <div className={styles.page}>
      <Head
        item={item}
        map={isOver(idea) ? undefined : byType("screen_map")}
        app={appOf(idea.appId)}
        people={[...people]}
        reload={reload}
      />
      {(all.some((one) => one.old) || connection.state !== "online") && (
        <PageState
          kind="offline"
          {...(connection.state === "online" && { title: "Not up to date" })}
          text="You see what was loaded last."
          action={
            all.some((one) => one.old) && (
              <Button onClick={reload}>Try again</Button>
            )
          }
        />
      )}
      {!may(me, "ideas", "edit", idea.ownerId) && (
        <ViewOnly idea={idea} owner={item.owner} reload={reload} />
      )}
      {idea.state === "cancelled" && (
        <Ended
          title="This idea was cancelled"
          text={item.why}
          action={
            may(me, "start", "on") && (
              <Button onClick={commands.reopen}>Reopen idea</Button>
            )
          }
        />
      )}
      {idea.state === "declined" && (
        <Ended
          title="This idea was declined"
          text={item.why}
          action={
            may(me, "start", "on") && (
              <Button onClick={() => beginning.commands.reopen(idea)}>
                Reopen
              </Button>
            )
          }
        />
      )}
      {idea.state === "archived" && (
        <Ended
          title="This idea is archived"
          text="It is out of the lists. Work on it goes on."
          action={
            may(me, "ideas", "edit", idea.ownerId) && (
              <Button onClick={() => commands.archive(false)}>
                Bring it back
              </Button>
            )
          }
        />
      )}
      {paused && (
        <Ended
          title="This idea is paused"
          text="No agent starts anything new."
          action={
            maySteer && <Button onClick={commands.resume}>Continue</Button>
          }
        />
      )}
      {!open.length &&
        working.some((run) => run.state === "waiting_to_start") && (
          <WaitsForYes appId={idea.appId} onYes={reload} />
        )}
      {failed ? (
        <PageState
          kind="error"
          text={failed}
          action={<Button onClick={reload}>Try again</Button>}
        />
      ) : loading ? (
        <PageState kind="loading" />
      ) : (
        <Tabs
          label="Views of the idea"
          value={tab}
          end={
            <>
              <Beginning idea={idea} commands={beginning.commands} />
              <ViewOptions view={view} />
              <Actions
                idea={idea}
                tickets={own}
                goals={goals}
                stops={stopsWith(
                  idea,
                  runs?.data?.runs ?? none,
                  tickets?.data ?? none,
                  inbox.data?.cards ?? none,
                )}
                commands={commands}
                reload={reload}
              />
              <IconButton
                icon="sidebar"
                label={panel ? "Hide side panel" : "Show side panel"}
                title={panel ? "Hide side panel" : "Show side panel"}
                aria-expanded={panel}
                onClick={() => setPanel(!panel)}
              />
            </>
          }
          beside={
            panel && (
              <Side
                idea={idea}
                stages={stages}
                needs={mine.length}
                people={peopleOf(idea, entries, read, [...people])}
                entries={entries}
                names={names}
                onTab={show}
                onDecide={() => {
                  const [first] = mine;
                  if (first) setAim({ card: first.decision.id });
                  show("conversation");
                }}
              />
            )
          }
          onValueChange={(next) => show(next as Tab)}
          tabs={[
            {
              value: "conversation",
              label: "Conversation",
              count: open.length,
              waits: mine.length > 0,
              content: (
                <Conversation
                  item={{ ...idea, kind: "idea" }}
                  entries={entries}
                  cards={cards}
                  names={names}
                  maySteer={maySteer}
                  working={working.filter((run) => run.state === "working")}
                  onStop={
                    maySteer &&
                    !paused &&
                    working.some((run) => run.state === "working")
                      ? commands.pause
                      : undefined
                  }
                  aim={aim}
                  reload={reload}
                />
              ),
            },
            {
              value: "overview",
              label: "Overview",
              content: (
                <Overview
                  summary={summaryOf(idea, stages, own)}
                  stages={stages}
                  cards={open}
                  rows={rows}
                  tickets={own}
                  onTab={show}
                />
              ),
            },
            {
              value: "requirements",
              label: "Requirements",
              content: document(
                "requirements",
                "No requirements yet",
                "They are written after Discovery. You can follow it in the conversation.",
              ),
            },
            {
              value: "map",
              label: "Screen map",
              content:
                idea.screensChange === false ? (
                  <Nothing
                    title="No screens change"
                    text={`${idea.title} changes APIs, data or jobs only, so the menu and the screens stay as they are.`}
                  />
                ) : (
                  document(
                    "screen_map",
                    "No screen map yet",
                    "It is made after the requirements. It names every screen that is new or changes.",
                  )
                ),
            },
            {
              value: "screens",
              label: "Screens",
              count: rows.length,
              content: (
                <Asked<Designs>
                  when={!!designs && sees(me, designs)}
                  path="/designs"
                  kinds={["screen", "decision", "document"]}
                >
                  {(all) => (
                    <Screens
                      idea={idea}
                      rows={rows}
                      drawn={byType("screen")}
                      designs={all?.data}
                      onScreen={(id) => go(`/designs/workspace?file=${id}`)}
                      onDesign={
                        all &&
                        (() =>
                          go(
                            `/designs/workspace?idea=${idea.number}&of=${idea.id}`,
                          ))
                      }
                    />
                  )}
                </Asked>
              ),
            },
            {
              value: "documents",
              label: "Documents",
              count: read.length,
              content: (
                <Documents
                  documents={read}
                  loading={documents.loading}
                  error={documents.error}
                  onRetry={documents.reload}
                  end={(one) => {
                    const stage = stages.find(
                      (s) => s.document?.id === one.id && s.tab !== "documents",
                    );
                    return (
                      stage && (
                        <LinkButton onClick={() => show(stage.tab)}>
                          {stage.open}
                        </LinkButton>
                      )
                    );
                  }}
                />
              ),
            },
            {
              value: "tickets",
              label: "Tickets",
              count: own.length,
              content:
                own.length && (isProposed(idea) || cardOf("plan_price")) ? (
                  <Split
                    idea={idea}
                    tickets={own}
                    documents={read}
                    screens={rows}
                    app={appOf(idea.appId)}
                    card={cardOf("plan_price")}
                    people={[...people]}
                    at={
                      slicing?.state === "now" && !slicing.waits
                        ? `Being made again. ${slicing.line}`
                        : undefined
                    }
                  />
                ) : (
                  <Tickets
                    idea={idea}
                    tickets={own}
                    people={[...people]}
                    releases={releases?.data}
                    end={
                      <Coverage {...coverageOf(pointsOf(read), rows, own)} />
                    }
                  />
                ),
            },
          ]}
        />
      )}
      {bringing && (
        <Bring idea={idea} onClose={() => setBringing(false)} onDone={reload} />
      )}
      {commands.dialog}
      {beginning.dialog}
    </div>
  );
}

/** One line for an idea on which nothing goes on, or that is out of sight. */
function Ended({
  title,
  text,
  action,
}: {
  title: string;
  text: string | undefined;
  action: React.ReactNode;
}) {
  return (
    <PageState
      kind="view_only"
      title={title}
      {...(text && { text })}
      action={action}
    />
  );
}
