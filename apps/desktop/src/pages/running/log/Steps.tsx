// The lines of a run: the main moments, or every step with its filters.
import type { RunDetail, RunStep } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  LinkButton,
  LogLine,
  LogLines,
  PageState,
  SearchField,
  Spinner,
  Written,
} from "@asmodeus/ui";
import { useMemo, useState } from "react";
import { useParts } from "../../../parts/context.ts";
import { clock } from "../rows.ts";
import {
  countsOf,
  type Filter,
  filterLines,
  filters,
  type Gap,
  type Line,
  linesOf,
  readWord,
  shortened,
} from "./lines.ts";
import styles from "./RunLog.module.css";

/** Where the person wants to go. A new object each time. */
export type Aim = { key: string };

export type View = {
  every: boolean;
  filter: Filter;
  search: string;
  follow: boolean;
  aim: Aim | undefined;
};

type Props = {
  detail: RunDetail;
  steps: RunStep[];
  gaps: Gap[];
  loaded: boolean;
  deleted: boolean;
  error: string | undefined;
  reload: () => void;
  /** Where a changed file can be looked at. */
  changes: ((path: string) => void) | undefined;
  view: View;
  change: (next: Partial<View>) => void;
};

export function Steps(props: Props) {
  const { detail, steps, gaps, loaded, view, change } = props;
  const { every, filter, search, aim } = view;
  const { done } = useParts();
  const { run, moments, checkpoints } = detail;
  const working = run.state === "working";
  const now = new Date();

  const all = useMemo(
    () => linesOf({ moments, checkpoints, steps, gaps, every }),
    [moments, checkpoints, steps, gaps, every],
  );
  const lines = useMemo(
    () => (every ? filterLines(all, filter, search) : all),
    [all, every, filter, search],
  );
  const keys = useMemo(() => lines.map((line) => line.key), [lines]);
  const counts = useMemo(() => countsOf(all), [all]);

  const narrowed = every && (filter !== "all" || !!search.trim());
  const follow = view.follow && working && !narrowed;
  // How many steps there were when the person left the end.
  const [seen, setSeen] = useState(0);
  const news = working && !view.follow && seen ? steps.length - seen : 0;
  const onFollow = (next: boolean) => {
    if (!next) setSeen(steps.length);
    change({ follow: next });
  };
  const goOn = () => change({ follow: true, filter: "all", search: "" });

  const [open, setOpen] = useState(new Map<string, boolean>());
  const [whole, setWhole] = useState(new Set<string>());
  const wanted = search.trim().toLowerCase();

  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => done("Copied."),
      () => done("It could not be copied."),
    );

  const draw = (line: Line) => {
    const found = !!wanted && !!line.output?.toLowerCase().includes(wanted);
    const isOpen = open.get(line.key) ?? found;
    const short =
      line.output === undefined || whole.has(line.key) || found
        ? undefined
        : shortened(line.output);
    const { path } = line;
    return {
      ...(path !== undefined &&
        props.changes && {
          actions: (
            <LinkButton onClick={() => props.changes?.(path)}>
              See the change
            </LinkButton>
          ),
        }),
      ...(line.output !== undefined && {
        details: short?.text ?? line.output,
        detailsLabel: line.opens ?? "Output",
        open: isOpen,
        onOpenChange: (next: boolean) => {
          setOpen((old) => new Map(old).set(line.key, next));
          // Reading an output stops the log from running away.
          if (next && follow) onFollow(false);
        },
        tools: (
          <>
            <Button variant="quiet" onClick={() => copy(line.output ?? "")}>
              Copy
            </Button>
            {short && (
              <Button
                variant="quiet"
                onClick={() => setWhole((old) => new Set(old).add(line.key))}
              >
                Show all {short.lines} lines
              </Button>
            )}
            {!!line.leftOut && (
              <span>{line.leftOut} lines in the middle were not kept.</span>
            )}
          </>
        ),
      }),
    };
  };

  const ended = run.state === "finished" || run.state === "stopped";
  const nothing = loaded && steps.length === 0;

  return (
    <div className={styles.log}>
      {every && (
        <div className={styles.tools}>
          <Choice
            small
            label="Show"
            value={filter}
            onValueChange={(next) =>
              change({ filter: next as Filter, follow: false })
            }
            options={filters.map(([value, label]) => ({
              value,
              label: value === "all" ? label : `${label} ${counts[value]}`,
            }))}
          />
          <SearchField
            label="Search this log"
            value={search}
            onValueChange={(next) => change({ search: next, follow: false })}
          />
          {working && (
            <Button
              aria-pressed={view.follow}
              title="Keep the newest step in view"
              onClick={() => (view.follow ? onFollow(false) : goOn())}
            >
              Follow
            </Button>
          )}
        </div>
      )}
      <p className={styles.intro}>
        {every ? "Every step. " : "The main moments, in plain words. "}
        <LinkButton
          onClick={() =>
            change({ every: !every, filter: "all", search: "", aim: undefined })
          }
        >
          {every ? "Show only the main moments" : "Show every step"}
        </LinkButton>
      </p>
      {props.deleted && (
        <p className={styles.intro}>
          This log was deleted: run logs are kept for a limited time. The
          summary, the cost and the changes are kept.
        </p>
      )}
      {nothing && ended && !props.deleted && (
        <p className={styles.intro}>
          No step-by-step log was kept for this run.
        </p>
      )}
      {!loaded && props.error && (
        <PageState
          kind="error"
          title="The steps did not load"
          text={props.error}
          action={<Button onClick={props.reload}>Try again</Button>}
        />
      )}
      {working && nothing && (
        <p className={styles.intro}>
          It has just started. Steps show up here as it works.
        </p>
      )}
      <LogLines
        label="Log"
        keys={keys}
        follow={follow}
        onFollowChange={(next) => {
          if (working && !(next && narrowed)) onFollow(next);
        }}
        aim={aim}
        line={(index, row) => {
          const line = lines[index] as Line;
          return (
            <LogLine
              row={row}
              time={clock(line.at, now)}
              kind={line.kind}
              text={line.written ? <Written text={line.text} /> : line.text}
              code={line.code}
              note={line.message ? readWord(line.message) : line.note}
              mark={aim?.key === line.key ? "here" : line.mark}
              error={line.failed ? "Failed" : undefined}
              {...draw(line)}
            />
          );
        }}
      />
      {narrowed && lines.length === 0 && loaded && (
        <p className={styles.intro} role="status">
          {search.trim()
            ? `Nothing in this log matches “${search.trim()}”.`
            : "No steps of this kind in this run."}
        </p>
      )}
      {!loaded && !props.error && <PageState kind="loading" />}
      {news > 0 && (
        <div className={styles.news}>
          <Button variant="main" onClick={goOn}>
            {news} new {news === 1 ? "step" : "steps"}
          </Button>
        </div>
      )}
      {working && (
        <p className={styles.working}>
          <Spinner />
          Working on the next step
        </p>
      )}
    </div>
  );
}
