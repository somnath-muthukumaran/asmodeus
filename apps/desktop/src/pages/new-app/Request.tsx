// Whoever may not create apps says which one they need. Those who may decide it.
import type { AppRequest, Decision, Inbox } from "@asmodeus/contracts";
import { Button, PageState, TextArea } from "@asmodeus/ui";
import { whoCan } from "../../app/words.ts";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { isOpen } from "../../parts/decision/rights.ts";
import { useRun } from "../home/useRun.ts";
import styles from "./NewApp.module.css";

export function Request({ onLeave }: { onLeave: () => void }) {
  const { me } = useParts();
  const { api, connection } = useSession();
  const inbox = useLoaded<Inbox>("/inbox", ["decision"]);
  const { busy, refused, run } = useRun();
  const draft = useDraft(me.person.id, "app-request", "");
  const who = whoCan(me.access, "apps", "on");
  const waits = inbox.data?.cards.find(
    ({ decision }) =>
      decision.kind === "app" &&
      decision.itemId === me.person.id &&
      isOpen(decision),
  );
  if (!inbox.data) {
    return inbox.error ? (
      <PageState
        kind="error"
        text={inbox.error}
        action={<Button onClick={inbox.reload}>Try again</Button>}
      />
    ) : (
      <PageState kind="loading" />
    );
  }
  if (waits) {
    return (
      <>
        <h1 className={styles.title}>Your request is on its way</h1>
        <p className={styles.text}>
          {who} can answer it in Inbox. You get an update when one of them
          decides.
        </p>
        {waits.decision.reason && (
          <p className={styles.said}>{waits.decision.reason}</p>
        )}
        <div className={styles.line}>
          <Button onClick={onLeave}>Done</Button>
        </div>
      </>
    );
  }
  const text = draft.value.trim();
  const send = () =>
    run(async () => {
      await api.request<Decision>("/app-requests", {
        method: "POST",
        body: { text } satisfies AppRequest,
      });
      draft.clear();
      inbox.reload();
    });
  return (
    <form
      className={styles.parts}
      onSubmit={(event) => {
        event.preventDefault();
        if (text && !connection.wait) send();
      }}
    >
      <h1 className={styles.title}>Ask for a new app</h1>
      <p className={styles.text}>
        {who} can create apps. Tell them what you need.
      </p>
      <TextArea
        label="Which app do you need, and what for?"
        placeholder="For example: an app for tax reports, for the finance team"
        maxLength={2000}
        value={draft.value}
        onChange={(event) => draft.change(event.target.value)}
      />
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
      <div className={styles.line}>
        <Button
          type="submit"
          variant="main"
          busy={busy}
          disabled={!text || !!connection.wait}
          title={connection.wait}
        >
          Send the request
        </Button>
        <Button onClick={onLeave}>Cancel</Button>
      </div>
    </form>
  );
}
