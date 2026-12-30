// One file, line by line. It is read only when it is opened.

import type { FileChange } from "@asmodeus/contracts";
import {
  Button,
  ChangeLines,
  EmptyState,
  Flag,
  PageState,
  ViewSwitch,
  visible,
} from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded } from "../../../../lib/session.ts";
import styles from "./Changes.module.css";
import { Finding } from "./Finding.tsx";
import {
  type Entry,
  type FileOfJob,
  jobName,
  lastOf,
  linesOf,
  protectedWords,
} from "./facts.ts";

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
}: {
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
}: {
  path: string;
  one: FileOfJob;
  since: number | undefined;
  line: number | undefined;
  split: boolean;
}) {
  const read = useLoaded<FileChange>(path, []);
  const [shown, setShown] = useState<number>();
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
  const lines = linesOf(read.data.patch ?? "");
  if (!lines.length) {
    return (
      <EmptyState
        title={
          since === undefined
            ? "No lines to show"
            : `Nothing to show since checkpoint ${since}`
        }
        text="Either the lines did not change, or there are too many to show."
      />
    );
  }

  // A finding stands under its line. One whose line is not here stands above.
  const at = (entry: Entry, wanted: number) =>
    entry.kind === "fold"
      ? entry.lines.some((l) => l.after === wanted)
      : entry.kind !== "gap" && entry.after === wanted;
  const rest = new Set(one.findings);
  const card = (finding: FileOfJob["findings"][number], reveal: boolean) => (
    <div ref={reveal ? bring : undefined}>
      <Finding one={finding} technical plain={(text) => text} />
    </div>
  );
  const drawn = lines.map((entry) => {
    if (entry.kind === "fold" || entry.kind === "gap") return entry;
    const found = [...rest].filter((f) => f.line && at(entry, f.line));
    for (const f of found) rest.delete(f);
    return found.length
      ? {
          ...entry,
          below: found.map((f, i) => (
            <div key={i}>{card(f, f.line === line)}</div>
          )),
        }
      : entry;
  });
  const wanted = line ? drawn.findIndex((entry) => at(entry, line)) : -1;
  const limit = shown ?? Math.max(step, wanted + step / 2);
  const left = drawn.length - limit;
  return (
    <>
      {[...rest].map((finding, i) => (
        <div key={i}>{card(finding, false)}</div>
      ))}
      <ChangeLines
        label={`Lines of ${visible(one.file.path)}`}
        lines={left > 0 ? drawn.slice(0, limit) : drawn}
        split={split}
      />
      {left > 0 && (
        <Button onClick={() => setShown(limit + step)}>
          Show {Math.min(step, left)} more lines
        </Button>
      )}
    </>
  );
}

const bring = (element: HTMLElement | null) =>
  element?.scrollIntoView?.({ block: "center" });
