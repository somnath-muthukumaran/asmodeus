// The tab "Changes" of a ticket: what changed, in plain words first, then line
// by line. Lines are commented here; the card to accept is the one of the Inbox.
import type {
  InboxCard,
  PersonShort,
  Task,
  Ticket,
  TicketChanges,
} from "@asmodeus/contracts";
import {
  Button,
  EmptyState,
  Flag,
  LinkButton,
  PageState,
  PickMenu,
  Progress,
  visible,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useParts } from "../../../../parts/context.ts";
import { Decision } from "../../../../parts/decision/Decision.tsx";
import { useTechnical } from "../../../../parts/technical.tsx";
import { when } from "../../../../parts/time.tsx";
import styles from "./Changes.module.css";
import { Conflict } from "./conflict/Conflict.tsx";
import { conflictPage } from "./conflict/words.ts";
import { FileView, howWords } from "./FileView.tsx";
import {
  byRepository,
  count,
  type FileOfJob,
  filesOf,
  jobName,
  lastOf,
  total,
} from "./facts.ts";
import { useSplit, useViewed } from "./kept.ts";
import { type useChanges, useConflict } from "./load.ts";
import { useRemarks } from "./remarks.ts";
import { Summary } from "./Summary.tsx";

export function Changes({
  ticket,
  changes,
  tasks,
  repositories,
  cards,
  people,
}: {
  people: PersonShort[];
  /** The open decisions about the ticket. */
  cards: InboxCard[];
  ticket: Ticket;
  changes: ReturnType<typeof useChanges>;
  tasks: Task[];
  repositories: { id: string; name: string }[];
}) {
  const { data, error, loading, old, reload } = changes;
  if (error) {
    return (
      <PageState
        kind="error"
        text={error}
        action={<Button onClick={reload}>Try again</Button>}
      />
    );
  }
  if (loading || !data?.jobs) return <PageState kind="loading" />;
  const card = cards.find((one) => one.decision.id === data.decisionId);
  if (!data.jobs.length && data.state !== "conflict") {
    return (
      <EmptyState
        title="No changes yet"
        text="Changes show up here when an agent saves its first checkpoint."
      />
    );
  }
  return (
    <Shown
      ticket={ticket}
      changes={data}
      tasks={tasks}
      repositories={repositories}
      old={old}
      reload={reload}
      card={card}
      people={people}
    />
  );
}

/** Keys that are typed somewhere, or meant for something that is open. */
const elsewhere =
  "input, textarea, select, [contenteditable], [role=menu], [role=dialog]";

function Shown({
  ticket,
  changes,
  tasks,
  repositories,
  old,
  reload,
  card,
  people,
}: {
  people: PersonShort[];
  card: InboxCard | undefined;
  ticket: Ticket;
  changes: TicketChanges;
  tasks: Task[];
  repositories: { id: string; name: string }[];
  old: boolean;
  reload: () => void;
}) {
  const { me, go, address } = useParts();
  const [technical, setTechnical] = useTechnical();
  const [split, setSplit] = useSplit();
  const viewed = useViewed(me.person.id, ticket.id);
  const [chosen, setChosen] = useState<string>();
  const [chosenFile, setFile] = useState<
    { key: string; line?: number } | undefined
  >(() => {
    // A link can name the file to begin with.
    const path = new URLSearchParams(address.split("?", 2)[1] ?? "").get(
      "file",
    );
    return filesOf(changes).find((one) => one.file.path === path);
  });
  const main = useRef<HTMLDivElement>(null);
  const clash = useConflict(ticket.id);
  const conflict = clash.data?.conflict;
  // A link leads to it, and to one file of it.
  const wanted = new URLSearchParams(address.split("?", 2)[1] ?? "").get(
    "conflict",
  );
  const settling = wanted ? conflict : undefined;
  const picked = conflict?.files.find((one) => one.path === wanted);
  const settle = (path?: string) =>
    go(
      path === undefined
        ? `/tickets/${ticket.number}?tab=changes`
        : conflictPage(ticket.number, path),
      true,
    );
  const remarks = useRemarks(ticket.id, changes.mayRemark, reload);

  const scope = changes.jobs.find((job) => job.jobId === chosen)?.jobId;
  const jobs = changes.jobs.filter((job) => !scope || job.jobId === scope);
  const groups = byRepository(jobs);
  // In the order of the list.
  const all = filesOf(changes);
  const files = groups.flatMap((group) =>
    group.jobs.flatMap((job) => all.filter((f) => f.job === job)),
  );
  const at = technical ? files.findIndex((f) => f.key === chosenFile?.key) : -1;
  const open = files[at];

  const show = (key?: string, line?: number) => {
    if (wanted) settle();
    setFile(key ? { key, ...(line && { line }) } : undefined);
    if (main.current) main.current.scrollTop = 0;
  };
  const toFile = (one: FileOfJob | undefined) => one && (() => show(one.key));
  const mark = () => {
    if (!open) return;
    const on = !viewed.has(open);
    viewed.set(open, on);
    const next = files.slice(at + 1).find((f) => !viewed.has(f));
    if (on && next) show(next.key);
  };

  const keys = useRef((_: KeyboardEvent) => {});
  keys.current = (event) => {
    const from = event.target;
    if (
      !technical ||
      settling ||
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      (from instanceof Element && from.closest(elsewhere))
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    // The summary comes before the first file.
    if (key === "j" && files[at + 1]) show(files[at + 1]?.key);
    else if (key === "k" && at >= 0) show(files[at - 1]?.key);
    else if (key === "v") mark();
  };
  useEffect(() => {
    const hear = (event: KeyboardEvent) => keys.current(event);
    addEventListener("keydown", hear);
    return () => removeEventListener("keydown", hear);
  }, []);

  const repositoryName = (id: string) =>
    repositories.find((r) => r.id === id)?.name ?? "Repository";
  const several = byRepository(changes.jobs).length > 1;
  const away = changes.jobs.filter((job) => job.notReachable);
  const since = away
    .map((job) => lastOf(job).at)
    .sort()
    .at(-1);
  const sum = total(files);
  const seen = files.filter(viewed.has).length;
  const scoped = jobs.length === 1 && scope ? jobs[0] : undefined;

  return (
    <div className={styles.changes}>
      <div className={styles.bar}>
        <PickMenu
          title="Changes of"
          value={scope ?? ""}
          onPick={(value) => {
            setChosen(value || undefined);
            show();
          }}
          options={[
            { value: "", label: "Whole ticket" },
            ...byRepository(changes.jobs).flatMap((group) =>
              group.jobs.map((job) => ({
                value: job.jobId,
                label: jobName(job, technical),
                ...(several && { note: visible(repositoryName(group.id)) }),
              })),
            ),
          ]}
          trigger={
            <Button>
              {scoped ? jobName(scoped, technical) : "Whole ticket"}
            </Button>
          }
        />
        {technical ? (
          <>
            <span>{count(files.length, "file")}</span>
            <span className={styles.added}>+{sum.added}</span>
            <span className={styles.deleted}>−{sum.deleted}</span>
            <Progress
              label="Viewed"
              value={seen}
              max={files.length || 1}
              valueText={`${seen} of ${files.length} viewed`}
            />
          </>
        ) : (
          <LinkButton onClick={() => setTechnical(true)}>
            Show the code
          </LinkButton>
        )}
        {conflict && !settling && (
          <div className={styles.end}>
            <Button variant="main" onClick={() => settle("")}>
              Open the conflict
            </Button>
          </div>
        )}
        {changes.decisionId && !conflict && !settling && (
          <div className={styles.end}>
            <Button
              variant="main"
              onClick={() => go(`/inbox?item=${encodeURIComponent(ticket.id)}`)}
            >
              Open in Inbox
            </Button>
          </div>
        )}
      </div>
      {old && (
        <PageState
          kind="offline"
          title="Not up to date"
          text="You see what was loaded last."
          action={<Button onClick={reload}>Try again</Button>}
        />
      )}
      {since && (
        <PageState
          kind="offline"
          title="Computer not reachable"
          text={`You see the changes from the last checkpoint, saved ${when(new Date(since), new Date())}.`}
          action={<Button onClick={reload}>Try again</Button>}
        />
      )}
      <div className={styles.body}>
        {technical && (
          <nav className={styles.list} aria-label="Changed files">
            <button
              type="button"
              className={styles.entry}
              aria-current={(!open && !settling) || undefined}
              onClick={() => show()}
            >
              <span className={styles.name}>Summary</span>
              {changes.findings.length > 0 && (
                <span
                  className={styles.found}
                  title={count(changes.findings.length, "finding")}
                >
                  {changes.findings.length}
                </span>
              )}
            </button>
            {conflict?.files.map((one) => (
              <button
                key={one.path}
                type="button"
                className={styles.entry}
                aria-current={
                  (!!settling && one === (picked ?? conflict.files[0])) ||
                  undefined
                }
                onClick={() => settle(one.path)}
              >
                <span className={styles.name}>{visible(one.path)}</span>
                <Flag tone="bad" word="Conflict" />
              </button>
            ))}
            {groups.map((group) => (
              <div key={group.id}>
                {several && (
                  <h3 className={styles.repository}>
                    {visible(repositoryName(group.id))}
                  </h3>
                )}
                {group.jobs.map((job) => (
                  <div key={job.jobId}>
                    <p className={styles.task}>{jobName(job, true)}</p>
                    <ul className={styles.plain}>
                      {files
                        .filter((f) => f.job === job)
                        .map((f) => (
                          <li key={f.key}>
                            <Entry
                              one={f}
                              current={f === open && !settling}
                              viewed={viewed.has(f)}
                              onClick={() => show(f.key)}
                            />
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            ))}
          </nav>
        )}
        <div className={styles.main} ref={main}>
          {settling && clash.data ? (
            <Conflict
              ticket={ticket}
              found={clash.data}
              conflict={settling}
              card={card}
              people={people}
              path={picked?.path}
              onPath={settle}
              onBack={() => settle()}
              reload={() => {
                clash.reload();
                reload();
              }}
            />
          ) : wanted && clash.loading ? (
            <PageState kind="loading" />
          ) : wanted && clash.error ? (
            <PageState
              kind="error"
              text={clash.error}
              action={<Button onClick={clash.reload}>Try again</Button>}
            />
          ) : open ? (
            <FileView
              key={open.key}
              ticketId={ticket.id}
              one={open}
              line={chosenFile?.line}
              split={split}
              onSplit={setSplit}
              alone={me.alone}
              viewed={viewed.has(open)}
              onViewed={mark}
              onPrevious={toFile(files[at - 1])}
              onNext={toFile(files[at + 1])}
              remarks={remarks}
              comments={changes.comments.filter(
                (c) =>
                  c.repositoryId === open.job.repositoryId &&
                  c.path === open.file.path,
              )}
            />
          ) : (
            <Summary
              changes={changes}
              files={files}
              scope={scope}
              tasks={tasks}
              repositoryName={repositoryName}
              technical={technical}
              alone={me.alone}
              remarks={remarks}
              ticketId={ticket.id}
              reload={reload}
              card={card && <Decision card={card} now={Date.now()} chosen />}
              onFile={(key, line) => {
                setTechnical(true);
                show(key, line);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

const lock = "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z";

function Entry({
  one,
  current,
  viewed,
  onClick,
}: {
  one: FileOfJob;
  current: boolean;
  viewed: boolean;
  onClick: () => void;
}) {
  const { file, findings, approvers } = one;
  const name = file.path.split("/").at(-1) ?? "";
  const word = howWords[file.how];
  return (
    <button
      type="button"
      className={styles.entry}
      aria-current={current || undefined}
      title={`${word} · ${visible(file.path)}`}
      onClick={onClick}
    >
      <span className={styles.mark} data-how={file.how} aria-hidden="true">
        {word[0]}
      </span>
      <span className={styles.name}>
        <span>{visible(name)}</span>
        <span className={styles.quiet}>
          {visible(file.path.slice(0, file.path.length - name.length))}
        </span>
      </span>
      <span className={styles.spoken}>{word}</span>
      {approvers && (
        <svg
          className={styles.lock}
          viewBox="0 0 24 24"
          role="img"
          aria-label="Protected"
        >
          <path d={lock} />
        </svg>
      )}
      {findings.length > 0 && (
        <span className={styles.found}>
          {findings.length}
          <span className={styles.spoken}>
            {findings.length === 1 ? " finding" : " findings"}
          </span>
        </span>
      )}
      {viewed && <span className={styles.quiet}>Viewed</span>}
      <span className={styles.counts}>
        <span className={styles.added}>+{file.added}</span>{" "}
        {file.deleted > 0 && (
          <span className={styles.deleted}>−{file.deleted}</span>
        )}
      </span>
    </button>
  );
}
