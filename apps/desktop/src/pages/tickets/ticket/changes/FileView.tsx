// One file, line by line. It is read only when it is opened.

import type { FileChange, Remark } from "@asmodeus/contracts";
import {
  Button,
  ChangeLines,
  EmptyState,
  Flag,
  PageState,
  ViewSwitch,
  visible,
} from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useLoaded } from "../../../../lib/session.ts";
import styles from "./Changes.module.css";
import { Comment, NewComment } from "./Comments.tsx";
import { Finding } from "./Finding.tsx";
import {
  type Entry,
  type FileOfJob,
  jobName,
  lastOf,
  linesOf,
  protectedWords,
  unfolded,
} from "./facts.ts";
import type { Remarks } from "./remarks.ts";

/** Lines that are drawn at first, and with each press for more. */
const step = 400;

export const howWords = {
  added: "Added",
  changed: "Modified",
  deleted: "Deleted",
};

export function FileView({
  ticketId,
  one,
  line,
  split,
  onSplit,
  alone,
  viewed,
  onViewed,
  onPrevious,
  onNext,
  comments,
  remarks,
}: {
  /** Those on this file. */
  comments: Remark[];
  remarks: Remarks;
  ticketId: string;
  one: FileOfJob;
  /** The line to bring into view. */
  line: number | undefined;
  split: boolean;
  onSplit: (split: boolean) => void;
  alone: boolean;
  viewed: boolean;
  onViewed: () => void;
  onPrevious: (() => void) | undefined;
  onNext: (() => void) | undefined;
}) {
  const { file, job, checkpoint, earlier, approvers } = one;
  const [since, setSince] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const name = file.path.split("/").at(-1) ?? "";
  const dir = file.path.slice(0, file.path.length - name.length);
  const from = since ? earlier : undefined;
  return (
    <article className={styles.file} aria-label={visible(file.path)}>
      <div className={styles.fileHead}>
        <h2 className={styles.path}>
          <span className={styles.quiet}>{visible(dir)}</span>
          {visible(name)}
        </h2>
        <span className={styles.quiet}>{howWords[file.how]}</span>
        <span className={styles.added}>+{file.added}</span>
        <span className={styles.deleted}>−{file.deleted}</span>
        <div className={styles.end}>
          {earlier && (
            <ViewSwitch
              label="Changes to show"
              value={since ? "since" : "all"}
              onValueChange={(value) => setSince(value === "since")}
              options={[
                { value: "all", label: "From the start" },
                {
                  value: "since",
                  label: `Since checkpoint ${earlier.number}`,
                },
              ]}
            />
          )}
          <ViewSwitch
            label="Layout"
            value={split ? "split" : "one"}
            onValueChange={(value) => onSplit(value === "split")}
            options={[
              { value: "one", label: "Unified" },
              { value: "split", label: "Split" },
            ]}
          />
          <Button aria-pressed={viewed} title="Viewed (V)" onClick={onViewed}>
            {viewed ? "Viewed" : "Mark as viewed"}
          </Button>
          <span className={styles.steps}>
            <Button
              variant="quiet"
              aria-label="Previous file"
              title="Previous file (K)"
              disabled={!onPrevious}
              onClick={onPrevious}
            >
              Previous
            </Button>
            <Button
              variant="quiet"
              aria-label="Next file"
              title="Next file (J)"
              disabled={!onNext}
              onClick={onNext}
            >
              Next
            </Button>
          </span>
        </div>
      </div>
      <p className={styles.line}>
        <span className={styles.quiet}>{jobName(job, true)}</span>
        {approvers && (
          <Flag tone="warn" word={protectedWords(approvers, alone)} />
        )}
        {job.state === "working" && (
          <span className={styles.quiet}>
            Still writing · shows checkpoint {lastOf(job).number}
          </span>
        )}
      </p>
      {(file.binary || (file.generated && !anyway)) &&
        comments.map((c) => (
          <Comment key={c.id} one={c} remarks={remarks} place={lineOf(c)} />
        ))}
      {file.generated && !anyway ? (
        <EmptyState
          title="Generated file"
          text="A tool wrote this, so it is folded."
          action={
            <Button onClick={() => setAnyway(true)}>Show it anyway</Button>
          }
        />
      ) : file.binary ? (
        <EmptyState title="This file has no lines to show" />
      ) : (
        <Lines
          key={`${checkpoint.id} ${since}`}
          path={`/tickets/${ticketId}/changes/file?checkpoint=${encodeURIComponent(checkpoint.id)}&path=${encodeURIComponent(file.path)}${from ? `&since=${encodeURIComponent(from.id)}` : ""}`}
          one={one}
          since={from?.number}
          line={line}
          split={split}
          ticketId={ticketId}
          comments={comments}
          remarks={remarks}
        />
      )}
    </article>
  );
}

function Lines({
  path,
  one,
  since,
  line,
  split,
  ticketId,
  comments,
  remarks,
}: {
  path: string;
  one: FileOfJob;
  since: number | undefined;
  line: number | undefined;
  split: boolean;
  ticketId: string;
  comments: Remark[];
  remarks: Remarks;
}) {
  const read = useLoaded<FileChange>(path, []);
  const [shown, setShown] = useState<number>();
  const [writing, setWriting] = useState<number>();
  const box = useRef<HTMLDivElement>(null);
  if (read.error) {
    return (
      <PageState
        kind="error"
        text={read.error}
        action={<Button onClick={read.reload}>Try again</Button>}
      />
    );
  }
  if (!read.data) return <PageState kind="loading" />;
  const { commit, repositoryId } = one.checkpoint;
  // Only a comment on this version of the file stands under its line.
  const here = new Set(
    comments.flatMap((c) => (c.commit === commit && c.line ? [c.line] : [])),
  );
  const wantedLines = new Set([
    ...here,
    ...one.findings.flatMap((f) => (f.line ? [f.line] : [])),
    ...(line ? [line] : []),
  ]);
  const lines = unfolded(linesOf(read.data.patch ?? ""), wantedLines);
  const listed = comments.filter(
    (c) =>
      c.commit !== commit ||
      !lines.some((entry) => "after" in entry && entry.after === c.line),
  );
  const above = listed.map((c) => (
    <Comment key={c.id} one={c} remarks={remarks} place={lineOf(c)} />
  ));
  if (!lines.length) {
    return (
      <>
        {above}
        <EmptyState
          title={
            since === undefined
              ? "No lines to show"
              : `Nothing to show since checkpoint ${since}`
          }
          text="Either the lines did not change, or there are too many to show."
        />
      </>
    );
  }

  const at = (entry: Entry, wanted: number) =>
    entry.kind !== "fold" && entry.kind !== "gap" && entry.after === wanted;
  // A finding stands under its line. One whose line is not here stands above.
  const rest = new Set(one.findings);
  const card = (finding: FileOfJob["findings"][number], reveal: boolean) => (
    <div ref={reveal ? bring : undefined}>
      <Finding
        one={finding}
        technical
        plain={(text) => text}
        remarks={remarks}
      />
    </div>
  );
  /** Back to the number of the line that was commented. */
  const close = (number: number) => {
    setWriting(undefined);
    setTimeout(() =>
      box.current
        ?.querySelector<HTMLElement>(`[data-stop$=":${number}"]`)
        ?.focus(),
    );
  };
  const drawn = lines.map((entry) => {
    if (entry.kind === "fold" || entry.kind === "gap") return entry;
    const found = [...rest].filter((f) => f.line && at(entry, f.line));
    for (const f of found) rest.delete(f);
    const number = entry.after;
    const said = comments.filter(
      (c) => c.commit === commit && number !== undefined && c.line === number,
    );
    const field = number !== undefined && writing === number;
    const of = `${one.file.path}:${number}`;
    return found.length || said.length || field
      ? {
          ...entry,
          below: (
            <>
              {found.map((f) => (
                <div key={f.id}>{card(f, f.line === line)}</div>
              ))}
              {said.map((c) => (
                <Comment key={c.id} one={c} remarks={remarks} />
              ))}
              {field && (
                <NewComment
                  draft={`comment/${ticketId}/${repositoryId}/${commit}/${of}`}
                  title={`Comment on line ${number}`}
                  busy={remarks.busy}
                  disabled={!remarks.online}
                  error={remarks.error(of)}
                  onSend={(text) =>
                    remarks.comment(
                      of,
                      {
                        repositoryId,
                        path: one.file.path,
                        line: number,
                        commit,
                      },
                      text,
                    )
                  }
                  onClose={() => close(number)}
                />
              )}
            </>
          ),
        }
      : entry;
  });
  const wanted = line ? drawn.findIndex((entry) => at(entry, line)) : -1;
  const limit = shown ?? Math.max(step, wanted + step / 2);
  const left = drawn.length - limit;
  return (
    <div ref={box} className={styles.lines}>
      {above}
      {[...rest].map((finding) => (
        <div key={finding.id}>{card(finding, false)}</div>
      ))}
      <ChangeLines
        label={`Lines of ${visible(one.file.path)}`}
        lines={left > 0 ? drawn.slice(0, limit) : drawn}
        split={split}
        {...(remarks.mayRemark && {
          onComment: (to) => setWriting(to.after),
          canComment: (to) => to.after !== undefined,
        })}
      />
      {left > 0 && (
        <Button onClick={() => setShown(limit + step)}>
          Show {Math.min(step, left)} more lines
        </Button>
      )}
    </div>
  );
}

const lineOf = (c: Remark) => `Line ${c.line} of an earlier version`;

const bring = (element: HTMLElement | null) =>
  element?.scrollIntoView?.({ block: "center" });
