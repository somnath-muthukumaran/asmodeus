// The page of one release: what it needs now, its tickets, the merge queue of
// the app, and who changed what.
import {
  decisionDefaults,
  type HistoryLine,
  type Idea,
  type Inbox,
  type MergeEntry,
  type MergeQueue,
  may,
  type PersonShort,
  type Release,
  type ReleaseNote,
  type ReleaseStep,
  type Ticket,
  type TicketProgress,
} from "@asmodeus/contracts";
import {
  Button,
  EmptyState,
  Flag,
  IconButton,
  LinkButton,
  Menu,
  type MenuItem,
  PageState,
  Path,
  Progress,
  Status,
  Tabs,
} from "@asmodeus/ui";
import { useMemo, useState } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { Asked, type Loaded, useSeen } from "../../parts/Asked.tsx";
import { useApps } from "../../parts/apps.ts";
import { plain } from "../../parts/asking.tsx";
import { useParts } from "../../parts/context.ts";
import { OwnerMenu } from "../../parts/OwnerMenu.tsx";
import { Time } from "../../parts/time.tsx";
import { BackButton } from "../home/BackButton.tsx";
import { later } from "../home/useRun.ts";
import { itemsOf } from "../tickets/rows.ts";
import head from "../tickets/ticket/Ticket.module.css";
import { count, dayOf, limit, spent } from "../tickets/words.ts";
import {
  isOpenCard,
  lateBy,
  type Phase,
  phaseOf,
  type Row,
  rowsOf,
  statusOf,
} from "./facts.ts";
import { GoLive } from "./GoLive.tsx";
import { EditRelease } from "./NameAndDate.tsx";
import { mayDecideRelease, Now } from "./Now.tsx";
import { type Draft, Note, useCopyNote } from "./note/Note.tsx";
import { Queue } from "./Queue.tsx";
import styles from "./Releases.module.css";
import { ReleaseTickets } from "./ReleaseTickets.tsx";
import { TakeBack } from "./TakeBack.tsx";
import { AddTickets, MoveTickets } from "./Tickets.tsx";
import { Why } from "./Why.tsx";

export function ReleasePage() {
  const { address, go } = useParts();
  const seen = useSeen();
  const releases = useLoaded<Release[]>("/releases", ["release", "ticket"]);
  const number = decodeURIComponent(
    (address.split("?", 1)[0] ?? "").split("/")[2] ?? "",
  );
  const release = releases.data?.find((one) => one.number === number);

  if (!release) {
    return (
      <div className={head.lone}>
        <BackButton />
        <h1 className={styles.spoken} tabIndex={-1}>
          {number}
        </h1>
        {releases.loading ? (
          <PageState kind="loading" />
        ) : releases.error ? (
          <PageState
            kind="error"
            text={releases.error}
            action={<Button onClick={releases.reload}>Try again</Button>}
          />
        ) : (
          <EmptyState
            title="No release has this number"
            text={`There is no release ${number}, or you cannot see it.`}
            action={
              <Button onClick={() => go("/tickets")}>Open Tickets</Button>
            }
          />
        )}
      </div>
    );
  }
  return (
    <Asked<Ticket[]>
      key={release.id}
      when={seen("/tickets")}
      path="/tickets"
      kinds={["ticket", "decision", "job", "cost_line"]}
    >
      {(tickets) => (
        <Asked<MergeQueue>
          when={seen("/tickets")}
          path={`/apps/${release.appId}/merge-queue`}
          kinds={["app", "ticket", "decision", "job", "stage_run"]}
        >
          {(queue) => (
            <Asked<Idea[]> when={seen("/ideas")} path="/ideas" kinds={["idea"]}>
              {(ideas) => (
                <Full
                  release={release}
                  releases={releases}
                  tickets={tickets}
                  queue={queue}
                  ideas={ideas?.data}
                />
              )}
            </Asked>
          )}
        </Asked>
      )}
    </Asked>
  );
}

type Open =
  | { kind: "edit" | "add" | "reopen" }
  | { kind: "move"; ids: string[] }
  | { kind: "take-back"; ticket: Ticket };

const none: never[] = [];

function Full({
  release,
  releases,
  tickets,
  queue,
  ideas,
}: {
  release: Release;
  releases: NonNullable<Loaded<Release[]>>;
  tickets: Loaded<Ticket[]>;
  queue: Loaded<MergeQueue>;
  ideas: Idea[] | undefined;
}) {
  const { me, ask, done } = useParts();
  const { outbox, connection } = useSession();
  const { appOf } = useApps();
  const progress = useLoaded<TicketProgress[]>("/ticket-progress", [
    "ticket",
    "task",
    "stage_run",
    "job",
  ]);
  const inbox = useLoaded<Inbox>("/inbox", ["decision", "ticket", "release"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? none;
  const note = useLoaded<ReleaseNote>(`/releases/${release.id}/note`, [
    "release",
    "ticket",
    "message",
  ]);
  const copyNote = useCopyNote(release, note.data);
  const [draft, setDraft] = useState<Draft>();
  const [dialog, setDialog] = useState<Open>();
  const [tab, setTab] = useState("tickets");

  const today = new Date();
  const app = appOf(release.appId);
  const id = me.person.id;
  const items = useMemo(
    () =>
      itemsOf(
        {
          tickets: tickets?.data ?? none,
          progress: progress.data ?? none,
          cards: inbox.data?.cards ?? none,
          people,
          ideas,
        },
        id,
      ),
    [tickets?.data, progress.data, inbox.data, people, ideas, id],
  );
  const entries: MergeEntry[] = queue?.data?.entries ?? none;
  const rows = rowsOf(release, items, entries, today);
  const card = (inbox.data?.cards ?? none).find(
    (one) => one.item.id === release.id && isOpenCard(one.decision),
  );
  const phase = phaseOf(release, rows, card, today);
  const late = lateBy(release, today);

  const plans = may(me, "releases", "edit", release.ownerId);
  const rule =
    app?.decisionRules?.release ??
    decisionDefaults.decisions.find((d) => d.key === "release");
  const decides = mayDecideRelease(me, rule?.roles ?? []);
  const closed = phase === "released" || phase === "cancelled";
  // The tickets stay as they are once the release is ready.
  const open = !closed && phase !== "ready";

  const reload = () => {
    for (const one of [releases, tickets, queue, progress, inbox, note])
      one?.reload();
  };
  const step = async (next: ReleaseStep, what: string, reason?: string) => {
    await outbox.command(
      "/commands/release-step",
      { releaseId: release.id, step: next, ...(reason && { reason }) },
      what,
    );
    reload();
  };
  const tell = (next: ReleaseStep, what: string, said: string) => {
    if (connection.wait) done(later);
    step(next, what)
      .then(() => done(said))
      .catch((error) => done(plain(error)));
  };

  const steps = {
    goOn: () => tell("go_on", `Going on with ${release.name}`, "It goes on."),
    reopen: () =>
      phase === "ready"
        ? setDialog({ kind: "reopen" })
        : tell(
            "reopen",
            `Opening ${release.name} again`,
            "The release is open again.",
          ),
    released: () =>
      ask({
        title: `Mark ${release.name} as released?`,
        text: `${count(rows.length, "ticket")} ${rows.length === 1 ? "becomes" : "become"} “Released”. Nothing is deployed. This cannot be undone.`,
        confirmLabel: "Mark as released",
        run: () => step("released", `Marking ${release.name} as released`),
      }),
    changeDate: () => setDialog({ kind: "edit" }),
    move: (ids: string[]) => setDialog({ kind: "move", ids }),
    add: () => setDialog({ kind: "add" }),
    readNote: () => setTab("note"),
    copyNote: () => void copyNote(),
  };

  const loading = [tickets, queue, progress, inbox].some((one) => one?.loading);
  const failed = [tickets, queue, progress, inbox].find((one) => one?.error);
  const old = [releases, tickets, queue, progress, inbox].some(
    (one) => one?.old,
  );

  return (
    <div className={styles.page}>
      <Head
        release={release}
        phase={phase}
        rows={rows}
        late={late}
        people={people}
        ideas={ideas}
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
      {!plans && !decides && !closed && (
        <PageState kind="view_only" text="You can read this release." />
      )}
      {failed ? (
        <PageState
          kind="error"
          {...(failed.error && { text: failed.error })}
          action={<Button onClick={reload}>Try again</Button>}
        />
      ) : loading ? (
        <PageState kind="loading" />
      ) : (
        <Tabs
          label="Views of the release"
          value={tab}
          onValueChange={setTab}
          beside={null}
          end={
            <>
              {plans && open && (
                <Button onClick={steps.changeDate}>Edit name and date</Button>
              )}
              <Actions
                release={release}
                phase={phase}
                decides={decides}
                mayCancel={
                  plans && open && !rows.some((row) => row.merged || row.entry)
                }
                tickets={rows.length}
                onReopen={steps.reopen}
                onCancel={() => step("cancel", `Cancelling ${release.name}`)}
              />
            </>
          }
          tabs={[
            {
              value: "tickets",
              label: "Tickets",
              count: rows.length,
              content: (
                <div className={styles.body}>
                  <Now
                    release={release}
                    phase={phase}
                    rows={rows}
                    card={card}
                    app={app}
                    mayPlan={plans}
                    mayDecide={decides}
                    names={[...people]}
                    noteLines={note.data?.lines.length ?? 0}
                    steps={steps}
                  />
                  {(phase === "ready" || phase === "released") && (
                    <GoLive release={release} people={people} mayPlan={plans} />
                  )}
                  <ReleaseTickets
                    rows={rows}
                    mayMove={plans && open}
                    onAdd={steps.add}
                    onMove={(ticket) => steps.move([ticket.id])}
                    onTakeBack={
                      open
                        ? (ticket) => setDialog({ kind: "take-back", ticket })
                        : undefined
                    }
                  />
                  <Queue
                    appId={release.appId}
                    appName={app?.name}
                    entries={entries}
                    tickets={tickets?.data ?? none}
                    reload={reload}
                  />
                </div>
              ),
            },
            {
              value: "note",
              label: "Release note",
              content: (
                <Note
                  release={release}
                  note={note}
                  tickets={tickets?.data ?? none}
                  app={app?.name}
                  mayPlan={plans}
                  closed={closed}
                  draft={draft}
                  onDraft={setDraft}
                  reload={reload}
                />
              ),
            },
            {
              value: "history",
              label: "History",
              content: <History release={release} people={people} />,
            },
          ]}
        />
      )}
      {dialog?.kind === "edit" && (
        <EditRelease
          release={release}
          onClose={() => setDialog(undefined)}
          reload={reload}
        />
      )}
      {dialog?.kind === "add" && (
        <AddTickets
          release={release}
          tickets={tickets?.data ?? none}
          onClose={() => setDialog(undefined)}
          reload={reload}
        />
      )}
      {dialog?.kind === "move" && (
        <MoveTickets
          release={release}
          releases={releases.data ?? none}
          rows={rows}
          ids={dialog.ids}
          onClose={() => setDialog(undefined)}
          reload={reload}
        />
      )}
      {dialog?.kind === "take-back" && (
        <TakeBack
          ticket={dialog.ticket}
          app={app}
          onClose={() => setDialog(undefined)}
          reload={reload}
        />
      )}
      {dialog?.kind === "reopen" && (
        <Why
          title="Reopen the release?"
          text="It is no longer ready to release. Tickets can be added and moved again."
          label="Why is it reopened?"
          save="Reopen"
          onClose={() => setDialog(undefined)}
          send={async (reason) => {
            await step("reopen", `Opening ${release.name} again`, reason);
            done("The release is open again.");
            setDialog(undefined);
          }}
        />
      )}
    </div>
  );
}

function Head({
  release,
  phase,
  rows,
  late,
  people,
  ideas,
  reload,
}: {
  release: Release;
  phase: Phase;
  rows: Row[];
  late: number;
  people: readonly PersonShort[];
  ideas: Idea[] | undefined;
  reload: () => void;
}) {
  const { me, go } = useParts();
  const { outbox } = useSession();
  const { appOf } = useApps();
  const today = new Date();
  const from = [
    ...new Set(rows.flatMap((row) => row.item.ticket.ideaId ?? [])),
  ].flatMap((id) => ideas?.find((idea) => idea.id === id) ?? []);
  const idea = from.length === 1 ? from[0] : undefined;
  const merged = rows.filter((row) => row.merged).length;
  const all = rows.map((row) => row.item.ticket);
  const known = all.some((ticket) => ticket.spend !== undefined);
  const most = all.reduce((sum, ticket) => sum + (ticket.limit ?? 0), 0);
  const cost = all.reduce((sum, ticket) => sum + (ticket.spend ?? 0), 0);
  const notKnown = all.some((ticket) => ticket.priceNotKnown);

  return (
    <header className={head.head}>
      <div className={head.line}>
        <BackButton />
        <Path
          steps={[
            { label: "Tickets", onClick: () => go("/tickets") },
            {
              label: appOf(release.appId)?.name ?? "An app",
              onClick: () => go("/tickets"),
            },
            { label: release.number },
          ]}
        />
        <span className={head.end}>
          {idea && (
            <LinkButton onClick={() => go(`/ideas/${idea.number}`)}>
              From {idea.number} · {idea.title}
            </LinkButton>
          )}
          <OwnerMenu
            feature="releases"
            ownerId={release.ownerId}
            item={release.number}
            people={[...people]}
            onChange={async (ownerId) => {
              await outbox.change(
                `/releases/${release.id}`,
                { ownerId, revision: release.revision },
                `The owner of ${release.number}`,
              );
              reload();
            }}
          />
        </span>
      </div>
      <div className={head.line}>
        <span className={head.number}>{release.number}</span>
        <h1 className={head.title} tabIndex={-1}>
          {release.name}
        </h1>
        <Status {...statusOf(release, phase)} />
        {late > 0 && <Flag tone="bad" word={`${count(late, "day")} late`} />}
      </div>
      <div className={head.line}>
        {release.date && phase !== "released" && (
          <span className={head.quiet}>
            {late > 0 ? "Was planned" : "Planned"} for{" "}
            {dayOf(release.date, today)}
          </span>
        )}
        {phase !== "cancelled" &&
          (rows.length ? (
            <Progress
              label="Tickets"
              value={merged}
              max={rows.length}
              valueText={
                merged === rows.length
                  ? `All ${rows.length} merged`
                  : `${merged} of ${rows.length} ready`
              }
            />
          ) : (
            <span className={head.quiet}>No tickets yet</span>
          ))}
        {may(me, "costs", "view") && known && (
          <span className={head.quiet}>
            {notKnown && "at least "}
            {spent(cost)}
            {most > 0 && ` of ${limit(most)}`}
          </span>
        )}
      </div>
    </header>
  );
}

function Actions({
  release,
  phase,
  decides,
  mayCancel,
  tickets,
  onReopen,
  onCancel,
}: {
  release: Release;
  phase: Phase;
  decides: boolean;
  mayCancel: boolean;
  tickets: number;
  onReopen: () => void;
  onCancel: () => Promise<void>;
}) {
  const { ask, done } = useParts();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `asmodeus://open/releases/${release.number}`,
      );
      done(`Copied the app link to ${release.number}.`);
    } catch {
      done("Could not copy.");
    }
  };
  const items: MenuItem[] = [
    { label: "Copy link", note: "app link", onSelect: () => void copy() },
  ];
  if (phase === "ready" && decides) {
    items.push({ label: "Reopen the release", onSelect: onReopen });
  }
  if (mayCancel) {
    items.push({
      label: "Cancel the release",
      danger: true,
      onSelect: () =>
        ask({
          title: `Cancel ${release.name}?`,
          text: `${tickets ? `${count(tickets, "ticket")} ${tickets === 1 ? "goes" : "go"} back to “No release yet”, and the work goes on.` : "It has no tickets."} You can reopen it.`,
          confirmLabel: "Cancel the release",
          danger: true,
          run: onCancel,
        }),
    });
  }
  return (
    <Menu
      align="end"
      items={items}
      trigger={<IconButton icon="more" label="More actions" />}
    />
  );
}

function History({
  release,
  people,
}: {
  release: Release;
  people: readonly PersonShort[];
}) {
  const { me } = useParts();
  const { data, loading, error, reload } = useLoaded<HistoryLine[]>(
    `/releases/${release.id}/history`,
    ["release", "decision"],
  );
  if (error) {
    return (
      <PageState
        kind="error"
        text={error}
        action={<Button onClick={reload}>Try again</Button>}
      />
    );
  }
  if (loading || !data) return <PageState kind="loading" />;
  const who = (id: string | undefined) =>
    !id
      ? "Asmodeus:"
      : id === me.person.id
        ? "You"
        : (people.find((person) => person.id === id)?.name ?? "Somebody");
  return (
    <div className={styles.body}>
      <ul className={`${styles.box} ${styles.history}`}>
        {data.map((line, at) => (
          // Two lines can have the same time and words.
          <li key={`${line.at}-${at}`}>
            <span>
              {who(line.personId)} {line.text}
            </span>
            <Time at={line.at} />
          </li>
        ))}
      </ul>
    </div>
  );
}
