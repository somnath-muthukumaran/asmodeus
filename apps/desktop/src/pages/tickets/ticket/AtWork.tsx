// The work of an agent in the talk of a ticket: one line, which opens.
import type { PersonShort, RunDetail, RunRow } from "@asmodeus/contracts";
import { LinkButton, PageState, Spinner } from "@asmodeus/ui";
import { useState } from "react";
import { pageAt, sees } from "../../../app/pages.ts";
import { useLoaded } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { Stream } from "../../running/log/Stream.tsx";
import { doingText } from "../../running/rows.ts";
import { useFresh } from "../../running/run/useFresh.ts";
import styles from "./Ticket.module.css";
import { runName } from "./words.ts";

export function AtWork({
  run,
  people,
}: {
  run: RunRow;
  people: PersonShort[];
}) {
  const { me, go } = useParts();
  const [technical] = useTechnical();
  const [open, setOpen] = useState(false);
  const path = `/running?run=${encodeURIComponent(run.jobId)}`;
  const page = pageAt("/running")?.page;
  return (
    <section
      className={styles.atWork}
      aria-label={`${runName(run, technical)} at work`}
    >
      <details
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary>
          <Spinner />
          <strong>{runName(run, technical)}</strong>
          <span>{doingText(run.doing ?? "Working", technical)}</span>
        </summary>
        {open && <Work jobId={run.jobId} people={people} />}
      </details>
      {page && sees(me, page) && (
        <LinkButton onClick={() => go(path)}>Open the run</LinkButton>
      )}
    </section>
  );
}

/** What an agent did, below what it said about it. */
export function Worked(props: { jobId: string; people: PersonShort[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className={styles.worked}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>See what it did</summary>
      {open && <Work {...props} />}
    </details>
  );
}

function Work({ jobId, people }: { jobId: string; people: PersonShort[] }) {
  const detail = useLoaded<RunDetail>(`/runs/${jobId}`, ["job", "stage_run"]);
  useFresh(detail.data?.run.state === "working", detail.reload);
  if (detail.data) return <Stream detail={detail.data} people={people} />;
  return detail.error ? (
    <PageState
      kind="error"
      title="This run cannot be shown"
      text={detail.error}
    />
  ) : (
    <PageState kind="loading" />
  );
}
