// The summary in plain words: what the Reviewer wrote and found, and what each
// task did. It shows no file name unless technical details are on.
import type { Task, TicketChanges } from "@asmodeus/contracts";
import { Flag, LinkButton, visible } from "@asmodeus/ui";
import type { ReactNode } from "react";
import { RuleChanges } from "../../../../parts/decision/RuleChanges.tsx";
import { Time } from "../../../../parts/time.tsx";
import styles from "./Changes.module.css";
import { Finding } from "./Finding.tsx";
import {
  byRepository,
  count,
  type FileOfJob,
  jobName,
  jobState,
  plainly,
  protectedWords,
  total,
} from "./facts.ts";
import type { Remarks } from "./remarks.ts";

type State = { title: string; text?: string };

function stateOf(changes: TicketChanges, tasks: Task[]): State | undefined {
  const card = !!changes.decisionId;
  switch (changes.state) {
    case "writing": {
      const done = tasks.filter((task) => task.state === "done").length;
      return {
        title: "Not ready to try yet",
        ...(tasks.length && {
          text: `${done} of ${tasks.length} tasks are done.`,
        }),
      };
    }
    case "ready":
      return card
        ? {
            title: "Ready for you to try",
            text: "Look at what changed if you like, then answer the card.",
          }
        : { title: "Waits for a yes" };
    case "accepted":
      return { title: "Accepted" };
    case "changes_asked":
      return {
        title: "Changes requested",
        text: "The agents work on what was asked for.",
      };
    case "conflict":
      return {
        title: "Merge conflict",
        ...(card && {
          text: "Another change of the same code was merged first.",
        }),
      };
    default:
      return undefined;
  }
}

export function Summary({
  changes,
  files,
  scope,
  tasks,
  repositoryName,
  technical,
  alone,
  onFile,
  remarks,
  card,
  ticketId,
  reload,
}: {
  remarks: Remarks;
  /** The decision about this code, the same as in the Inbox. */
  card: ReactNode;
  ticketId: string;
  reload: () => void;
  changes: TicketChanges;
  /** Those of the chosen scope. */
  files: FileOfJob[];
  /** The one job that is looked at, when not the whole ticket. */
  scope: string | undefined;
  tasks: Task[];
  repositoryName: (id: string) => string;
  technical: boolean;
  alone: boolean;
  onFile: (key: string, line?: number) => void;
}) {
  const { summary } = changes;
  const plain = plainly(changes);
  const say = (text: string) => (technical ? visible(text) : plain(text));
  const jobs = changes.jobs.filter((job) => !scope || job.jobId === scope);
  const findings = scope
    ? changes.findings.filter((one) =>
        files.some((f) => f.findings.includes(one)),
      )
    : changes.findings;
  const groups = byRepository(jobs);
  const state = scope ? undefined : stateOf(changes, tasks);
  const [head, ...rest] = (!scope && summary?.lines) || [];
  return (
    <div className={styles.summary}>
      <div>
        <h2 className={styles.head}>
          {head
            ? say(head)
            : scope && jobs[0]
              ? jobName(jobs[0], technical)
              : "What changed"}
        </h2>
        {rest.map((line, at) => (
          <p key={at} className={styles.words}>
            {say(line)}
          </p>
        ))}
        {!scope && (
          <p className={styles.quiet}>
            {summary ? (
              <>
                Written by the Reviewer · <Time at={summary.at} />
                {summary.outOfDate && ". The code has changed since."}
              </>
            ) : (
              "The Reviewer has not read this yet."
            )}
          </p>
        )}
      </div>
      {!scope && card}
      {state && !card && (
        <div className={styles.state}>
          <strong>{state.title}</strong>
          {state.text && <span>{state.text}</span>}
        </div>
      )}
      {findings.length > 0 && (
        <section>
          <h3 className={styles.heading}>
            {count(findings.length, "thing")} to look at
          </h3>
          <ul className={styles.plain}>
            {findings.map((one) => {
              const file = files.find((f) => f.findings.includes(one));
              return (
                <li key={one.id}>
                  <Finding
                    remarks={remarks}
                    one={one}
                    technical={technical}
                    plain={plain}
                    onOpen={file && (() => onFile(file.key, one.line))}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {!card && (
        // The card shows them itself, with the yes.
        <RuleChanges
          ticketId={ticketId}
          all={changes.ruleChanges}
          commits={[]}
          may={false}
          reload={reload}
        />
      )}
      <section>
        <h3 className={styles.heading}>What changed</h3>
        {groups.map((group) => (
          <div key={group.id} className={styles.group}>
            {groups.length > 1 && (
              <h4 className={styles.repository}>
                {visible(repositoryName(group.id))}
              </h4>
            )}
            <ul className={styles.tasks}>
              {group.jobs.map((job) => {
                const own = files.filter((f) => f.job === job);
                const kept = own.flatMap((f) => (f.approvers ? [f] : []));
                const sum = total(own);
                return (
                  <li key={job.jobId}>
                    {job.done.length ? (
                      job.done.map((line, at) => (
                        <p key={at} className={styles.words}>
                          {say(line)}
                        </p>
                      ))
                    ) : (
                      <p className={styles.quiet}>Nothing is described yet.</p>
                    )}
                    <p className={styles.line}>
                      <span className={styles.quiet}>
                        {jobName(job, technical)} · {jobState(job)}
                      </span>
                      {kept[0]?.approvers && (
                        <Flag
                          tone="warn"
                          word={protectedWords(kept[0].approvers, alone)}
                        />
                      )}
                    </p>
                    {technical && (
                      <p className={styles.line}>
                        {own.map((f) => (
                          <LinkButton
                            key={f.key}
                            title={visible(f.file.path)}
                            onClick={() => onFile(f.key)}
                          >
                            {visible(f.file.path.split("/").at(-1) ?? "")}
                          </LinkButton>
                        ))}
                        <span className={styles.added}>+{sum.added}</span>
                        <span className={styles.deleted}>−{sum.deleted}</span>
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
