// What a person still has to do before people can use the app. Asmodeus stops
// at "Ready to release", so it only says how, and keeps what was done.
import type {
  GoLiveState,
  GoLiveStep,
  GoLive as Live,
  PersonShort,
  Release,
} from "@asmodeus/contracts";
import {
  Button,
  IconButton,
  Menu,
  PageState,
  PickMenu,
  TodoRows,
} from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";
import { useParts } from "../../parts/context.ts";
import { later } from "../home/useRun.ts";
import { dayOf } from "../tickets/words.ts";
import styles from "./Releases.module.css";

export function GoLive({
  release,
  people,
  mayPlan,
}: {
  release: Release;
  people: readonly PersonShort[];
  mayPlan: boolean;
}) {
  const { me, done } = useParts();
  const { outbox, connection } = useSession();
  const [busy, setBusy] = useState<string>();
  const { data, error, reload } = useLoaded<Live>(
    `/releases/${release.id}/go-live`,
    ["app", "person"],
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
  if (!data) return <PageState kind="loading" />;

  const mark = async (
    step: GoLiveStep,
    answer: GoLiveState,
    personId?: string,
  ) => {
    setBusy(step.key);
    if (connection.wait) done(later);
    try {
      await outbox.command(
        "/commands/mark-todo",
        {
          releaseId: release.id,
          key: step.key,
          answer,
          ...(personId && { personId }),
        },
        step.title,
      );
      reload();
    } catch (reason) {
      done(plain(reason));
    } finally {
      setBusy(undefined);
    }
  };
  const nameOf = (id: string | undefined) =>
    id === me.person.id
      ? "you"
      : (people.find((one) => one.id === id)?.name ?? "somebody");
  const lineOf = (step: GoLiveStep) => {
    if (step.addedSince) {
      return `New since it was done: ${step.addedSince.join(", ")}`;
    }
    if (step.state === "open") return step.why;
    const day = step.at && dayOf(step.at.slice(0, 10), new Date());
    if (step.state === "not_needed") return `Not needed · ${day}`;
    const first =
      step.personId && !me.alone
        ? `First is ${nameOf(step.personId)} · marked`
        : "Marked";
    return `${first}${me.alone ? "" : ` by ${nameOf(step.byId)}`} · ${day}`;
  };

  return (
    <section aria-label="What comes next">
      <p className={`${styles.quiet} ${styles.lead}`}>
        Asmodeus puts nothing live. A person takes these steps outside of the
        app, one after the other, and ticks them here. They count for later
        releases too.
      </p>
      <TodoRows
        label="Go-live pack"
        rows={data.steps.map((step) => ({
          id: step.key,
          title: step.title,
          line: lineOf(step),
          done: step.state !== "open",
          more: {
            label: "How to do it",
            content: (
              <>
                <ol className={styles.how}>
                  {step.how.map((one) => (
                    <li key={one}>{one}</li>
                  ))}
                </ol>
                {step.settings.length > 0 && (
                  <p className={styles.names}>
                    The app asks for:{" "}
                    <span className={styles.number}>
                      {step.settings.join(", ")}
                    </span>
                  </p>
                )}
              </>
            ),
          },
          action: mayPlan && (
            <span className={styles.buttons}>
              {step.key === "on_call" && !me.alone ? (
                <PickMenu
                  title="Who is called first"
                  trigger={
                    <Button
                      aria-label={`Choose: ${step.title}`}
                      busy={busy === step.key}
                    >
                      Choose
                    </Button>
                  }
                  options={people
                    .filter((one) => one.status === "active")
                    .map((one) => ({ value: one.id, label: one.name }))}
                  onPick={(id) => void mark(step, "done", id)}
                />
              ) : (
                <Button
                  aria-label={`Done: ${step.title}`}
                  busy={busy === step.key}
                  onClick={() =>
                    void mark(
                      step,
                      "done",
                      step.key === "on_call" ? me.person.id : undefined,
                    )
                  }
                >
                  Done
                </Button>
              )}
              <Menu
                align="end"
                items={[
                  {
                    label: "Not needed",
                    onSelect: () => void mark(step, "not_needed"),
                  },
                ]}
                trigger={
                  <IconButton
                    icon="more"
                    label={`More actions for: ${step.title}`}
                  />
                }
              />
            </span>
          ),
          doneAction: mayPlan && (
            <Button
              variant="quiet"
              aria-label={`Open again: ${step.title}`}
              busy={busy === step.key}
              onClick={() => void mark(step, "open")}
            >
              Open again
            </Button>
          ),
        }))}
      />
    </section>
  );
}
