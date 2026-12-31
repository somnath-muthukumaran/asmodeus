// The page of one ticket: its head, the tabs and the panel beside them.
import {
  type Agreement,
  type Document,
  type Idea,
  type Inbox,
  type ItemConversation,
  may,
  type PersonShort,
  type Release,
  type RunList,
  type Task,
  type Ticket,
  type TicketProgress,
} from "@asmodeus/contracts";
import { Button, EmptyState, IconButton, PageState, Tabs } from "@asmodeus/ui";
import { useState } from "react";
import { pages, sees } from "../../../app/pages.ts";
import { addToDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { WaitsForYes } from "../../../parts/first-work/FirstWork.tsx";
import { OpenIt } from "../../../parts/openit/OpenIt.tsx";
import { useTechnical } from "../../../parts/technical.tsx";
import { ViewOptions } from "../../../parts/ViewOptions.tsx";
import { useView } from "../../../parts/view.ts";
import { BackButton } from "../../home/BackButton.tsx";
import { Actions, useCommands } from "./Actions.tsx";
import { Asked, type Loaded } from "./Asked.tsx";
import { Conversation } from "./Conversation.tsx";
import { Changes } from "./changes/Changes.tsx";
import { filesOf } from "./changes/facts.ts";
import { useChanges } from "./changes/load.ts";
import { Checks } from "./checks/Checks.tsx";
import { Documents } from "./Documents.tsx";
import {
  flagsOf,
  isOver,
  isPaused,
  liveRuns,
  mineOf,
  openCards,
  partsOf,
  type Tab,
  type Target,
} from "./facts.ts";
import { planOf } from "./graph/facts.ts";
import { agreed, Graph, type Shown } from "./graph/Graph.tsx";
import { AgreementsPanel, TaskPanel } from "./graph/TaskPanel.tsx";
import { Head } from "./Head.tsx";
import { Overview } from "./Overview.tsx";
import { Side } from "./Side.tsx";
import styles from "./Ticket.module.css";

export function TicketPage() {
  const { me, address, go } = useParts();
  const tickets = useLoaded<Ticket[]>("/tickets", [
    "ticket",
    "decision",
    "job",
    "cost_line",
  ]);
  const number = decodeURIComponent(
    (address.split("?", 1)[0] ?? "").split("/")[2] ?? "",
  );
  const ticket = tickets.data?.find((t) => t.number === number);
  const seen = (path: string) => {
    const page = pages.find((p) => p.path === path);
    return !!page && sees(me, page);
  };

  if (!ticket) {
    return (
      <div className={styles.lone}>
        <BackButton />
        <h1 className={styles.spoken} tabIndex={-1}>
          {number}
        </h1>
        {tickets.loading ? (
          <PageState kind="loading" />
        ) : tickets.error ? (
          <PageState
            kind="error"
            text={tickets.error}
            action={<Button onClick={tickets.reload}>Try again</Button>}
          />
        ) : (
          <EmptyState
            title="No ticket has this number"
            text={`There is no ticket ${number}, or you cannot see it.`}
            action={
              <Button onClick={() => go("/tickets")}>Open Tickets</Button>
            }
          />
        )}
      </div>
    );
  }

  return (
    <Asked<Release[]>
      key={ticket.id}
      when={seen("/releases")}
      path="/releases"
      kinds={["release", "ticket"]}
    >
      {(releases) => (
        <Asked<Idea[]> when={seen("/ideas")} path="/ideas" kinds={["idea"]}>
          {(ideas) => (
            <Asked<RunList>
              when={may(me, "running", "view")}
              path={`/runs?itemKind=ticket&itemId=${ticket.id}`}
              kinds={[
                "job",
                "stage_run",
                "decision",
                "ticket",
                "task",
                "organisation",
              ]}
            >
              {(runs) => (
                <Asked<Document[]>
                  when={!!ticket.ideaId && seen("/ideas")}
                  path={`/documents?itemKind=idea&itemId=${ticket.ideaId}`}
                  kinds={["idea", "decision", "document", "stage_run"]}
                >
                  {(ofIdea) => (
                    <Full
                      ticket={ticket}
                      tickets={tickets}
                      releases={releases}
                      idea={ideas?.data?.find((i) => i.id === ticket.ideaId)}
                      ofIdea={ofIdea}
                      runs={runs}
                    />
                  )}
                </Asked>
              )}
            </Asked>
          )}
        </Asked>
      )}
    </Asked>
  );
}

const inMain = ["ready_to_release", "released"];

/** The app with the ticket in it, once it is in main. Before that its card has it. */
function TryIt({ ticket, onProof }: { ticket: Ticket; onProof: () => void }) {
  if (!inMain.includes(ticket.state)) return null;
  return (
    <OpenIt
      key={ticket.id}
      ticketId={ticket.id}
      number={ticket.number}
      word="Open your app"
      closeWord="Close the app"
      onProof={onProof}
    />
  );
}

const tabs: Tab[] = [
  "conversation",
  "overview",
  "graph",
  "changes",
  "checks",
  "documents",
];

function Full({
  ticket,
  tickets,
  releases,
  idea,
  ofIdea,
  runs,
}: {
  ticket: Ticket;
  tickets: NonNullable<Loaded<Ticket[]>>;
  releases: Loaded<Release[]>;
  idea: Idea | undefined;
  ofIdea: Loaded<Document[]>;
  runs: Loaded<RunList>;
}) {
  const { me, address, go } = useParts();
  const { connection } = useSession();
  const [technical] = useTechnical();
  const { appOf } = useApps();
  const progress = useLoaded<TicketProgress[]>("/ticket-progress", [
    "ticket",
    "task",
    "stage_run",
    "job",
  ]);
  const inbox = useLoaded<Inbox>("/inbox", ["decision", "ticket"]);
  const jobs = useLoaded<RunList>("/runs", ["job", "stage_run"]);
  const people =
    useLoaded<PersonShort[]>("/people", ["person"]).data ?? ([] as const);
  const tasks = useLoaded<Task[]>(`/tasks?ticketId=${ticket.id}`, [
    "task",
    "ticket",
  ]);
  const agreements = useLoaded<Agreement[]>(
    `/tickets/${ticket.id}/agreements`,
    ["task", "ticket", "agreement"],
  );
  const talk = useLoaded<ItemConversation>(
    `/tickets/${ticket.id}/conversation`,
    [
      "message",
      "chat",
      "job",
      "stage_run",
      "decision",
      "ticket",
      "task",
      "organisation",
    ],
  );
  const documents = useLoaded<Document[]>(
    `/documents?itemKind=ticket&itemId=${ticket.id}`,
    ["decision", "ticket", "document", "stage_run"],
  );
  const changes = useChanges(ticket.id);
  const view = useView({});
  const [panel, setPanel] = useState(true);
  /** The decision to bring into view. A new object each time. */
  const [aim, setAim] = useState<{ card: string }>();

  const entries = talk.data?.entries ?? [];
  const cards = (inbox.data?.cards ?? []).filter(
    (card) => card.item.id === ticket.id,
  );
  const mine = mineOf(cards, me.person.id);
  const all = runs?.data?.runs ?? [];
  const release = releases?.data?.find((r) => r.id === ticket.releaseId);
  const at = progress.data?.find((p) => p.ticketId === ticket.id);
  const parts = partsOf(at?.parts ?? [], all, tasks.data ?? [], technical);
  const read = [...(ofIdea?.data ?? []), ...(documents.data ?? [])];

  const query = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const asked = query.get("tab");
  const tab = tabs.find((t) => t === asked) ?? "conversation";
  // Back leaves the ticket, and does not step through its tabs.
  const show = (next: Tab) => {
    const query = new URLSearchParams(location.search);
    for (const own of ["file", "part", "task", "conflict"]) query.delete(own);
    if (next === "conversation") query.delete("tab");
    else query.set("tab", next);
    const text = query.toString();
    go(`${location.pathname}${text && `?${text}`}`, true);
  };
  const plan = planOf(ticket, tasks.data ?? []);
  // A task goes by its number, so that a link to it can be read.
  const task = plan.find((t) => t.number === query.get("task"));
  const shown: Shown = {
    part: task?.part ?? query.get("part") ?? undefined,
    open: task?.id ?? (query.get("task") === agreed ? agreed : undefined),
  };
  const showInGraph = ({ part, open }: Shown) => {
    const next = new URLSearchParams({ tab: "graph" });
    if (part) next.set("part", part);
    const number = plan.find((t) => t.id === open)?.number ?? open;
    if (number) next.set("task", number);
    go(`${location.pathname}?${next}`, true);
  };
  const repositories = appOf(ticket.appId)?.repositories ?? [];
  const reload = () => {
    for (const one of [tickets, talk, runs, progress, inbox, tasks])
      one?.reload();
  };
  const commands = useCommands(ticket, reload);
  const follow = (to: Target) => {
    if ("page" in to) go(to.page);
    else if ("tab" in to) show(to.tab);
    else if ("resume" in to) commands.resume();
    else {
      setAim({ card: to.card });
      show("conversation");
    }
  };

  const maySteer = may(me, "running", "edit", ticket.ownerId);
  const flags = flagsOf(ticket, {
    tickets: tickets.data ?? [],
    release,
    idea,
    mine,
    cards,
    runs: all,
    decisionIds: entries.flatMap((e) => (e.decision ? [e.decision.id] : [])),
    maySteer,
  });
  const waits =
    !isOver(ticket) &&
    !openCards(cards).length &&
    (jobs.data?.runs ?? []).some(
      (run) => run.itemId === ticket.id && run.state === "waiting_to_start",
    );
  const names = { me: me.person.id, alone: me.alone, people: [...people] };
  const viewOnly =
    !maySteer &&
    !may(me, "tickets", "edit", ticket.ownerId) &&
    !may(me, "cancel", "on");

  const closed = (appOf(ticket.appId)?.repositories ?? []).flatMap((one) =>
    me.person.unreachable?.includes(one.id) &&
    ticket.repositories.some((r) => r.repositoryId === one.id)
      ? [one.name]
      : [],
  );
  const old = [tickets, talk, progress, inbox].some((one) => one.old);
  const failed = talk.error ?? progress.error ?? inbox.error;
  const open = openCards(cards).length;
  const checks = at?.checks;
  const inGraph = tab === "graph" ? shown.open : undefined;

  return (
    <div className={styles.page}>
      <Head
        ticket={ticket}
        app={appOf(ticket.appId)}
        release={release}
        idea={idea}
        people={[...people]}
        parts={parts}
        checks={checks}
        flags={flags}
        onFlag={follow}
        reload={reload}
      />
      {(old || connection.state !== "online") && (
        <PageState
          kind="offline"
          {...(connection.state === "online" && { title: "Not up to date" })}
          text="You see what was loaded last."
          action={old && <Button onClick={reload}>Try again</Button>}
        />
      )}
      {viewOnly && !isOver(ticket) && (
        <PageState
          kind="view_only"
          text="You can read this ticket and ask about it."
        />
      )}
      {closed.length > 0 && !isOver(ticket) && (
        <PageState
          kind="view_only"
          text={`This ticket changes ${closed.join(" and ")}, and you have no access to that code on this computer. Ask for access, or let somebody who has it start and accept this ticket.`}
        />
      )}
      {waits && <WaitsForYes appId={ticket.appId} onYes={reload} />}
      {failed ? (
        <PageState
          kind="error"
          text={failed}
          action={<Button onClick={reload}>Try again</Button>}
        />
      ) : talk.loading || progress.loading ? (
        <PageState kind="loading" />
      ) : (
        <Tabs
          label="Views of the ticket"
          value={tab}
          end={
            <>
              <TryIt ticket={ticket} onProof={() => show("checks")} />
              <ViewOptions view={view} />
              <Actions
                ticket={ticket}
                app={appOf(ticket.appId)}
                people={[...people]}
                releases={releases?.data}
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
            inGraph && task ? (
              <TaskPanel
                key={task.id}
                task={task}
                tasks={plan}
                ticket={ticket}
                runs={all}
                repository={
                  repositories.find((r) => r.id === task.repositoryId)?.name
                }
                onAsk={(name) => {
                  addToDraft(
                    me.person.id,
                    `ticket/${ticket.id}`,
                    `About ${name}: `,
                  );
                  show("conversation");
                }}
                onFlag={follow}
                onClose={() => showInGraph({ part: shown.part })}
                reload={reload}
              />
            ) : inGraph && agreements.data?.length ? (
              <AgreementsPanel
                agreements={agreements.data}
                repositories={repositories}
                onClose={() => showInGraph({})}
              />
            ) : panel ? (
              <Side
                ticket={ticket}
                tickets={tickets.data ?? []}
                appOf={appOf}
                parts={parts}
                runs={all}
                entries={entries}
                cards={cards}
                names={names}
                onFlag={follow}
              />
            ) : undefined
          }
          onValueChange={(next) => show(next as Tab)}
          tabs={[
            {
              value: "conversation",
              label: "Conversation",
              count: open,
              waits: mine.length > 0,
              content: (
                <Conversation
                  item={{ ...ticket, kind: "ticket" }}
                  entries={entries}
                  cards={cards}
                  names={names}
                  maySteer={maySteer}
                  working={all.filter((run) => run.state === "working")}
                  onStop={
                    maySteer &&
                    !isPaused(ticket) &&
                    all.some((run) => run.state === "working")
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
                  ticket={ticket}
                  tickets={tickets.data ?? []}
                  release={release}
                  app={appOf(ticket.appId)}
                  parts={parts}
                  runs={liveRuns(all)}
                  tasks={tasks.data ?? []}
                  checks={checks}
                  names={names}
                  cards={mine}
                  entries={entries}
                  onFlag={follow}
                />
              ),
            },
            {
              value: "graph",
              label: "Work graph",
              content: (
                <Graph
                  ticket={ticket}
                  tasks={tasks.data ?? []}
                  loading={tasks.loading}
                  error={tasks.error}
                  onRetry={tasks.reload}
                  agreements={agreements.data ?? []}
                  parts={parts}
                  runs={all}
                  repositories={repositories}
                  shown={shown}
                  onShow={showInGraph}
                  onFlag={follow}
                />
              ),
            },
            {
              value: "changes",
              label: "Changes",
              count: changes.data && filesOf(changes.data).length,
              content: (
                <Changes
                  ticket={ticket}
                  changes={changes}
                  tasks={tasks.data ?? []}
                  repositories={repositories}
                  cards={cards}
                  people={[...people]}
                />
              ),
            },
            {
              value: "checks",
              label: "Checks",
              count: checks?.total && `${checks.passed}/${checks.total}`,
              content: <Checks ticket={ticket} names={names} />,
            },
            {
              value: "documents",
              label: "Documents",
              count: read.length,
              content: (
                <Documents
                  documents={read}
                  loading={documents.loading || !!ofIdea?.loading}
                  error={documents.error ?? ofIdea?.error}
                  onRetry={() => {
                    documents.reload();
                    ofIdea?.reload();
                  }}
                />
              ),
            },
          ]}
        />
      )}
      {commands.dialog}
    </div>
  );
}
