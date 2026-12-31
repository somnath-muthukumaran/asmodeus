import { Button, Icon, SettingsGroup } from "@asmodeus/ui";
import { useId } from "react";
import { useSession } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { ToolRow } from "../../parts/tools/ToolRow.tsx";
import { useToolChecks } from "../../parts/tools/useToolChecks.ts";
import { useRun } from "../home/useRun.ts";
import styles from "./Inbox.module.css";
import type { NewsRow } from "./rows.ts";
import { age, newsWords } from "./words.ts";

/** One update in the reading pane. */
export function Entry({ row, now }: { row: NewsRow; now: number }) {
  const id = useId();
  const { kind, icon, text } = newsWords(row);
  return (
    <section className={styles.entry} aria-labelledby={id}>
      <p className={styles.kind}>
        <Icon name={icon} />
        <span>{kind}</span>
        <span className={styles.age}>{age(row, now)}</span>
      </p>
      <h3 id={id} className={styles.question}>
        {text}
      </h3>
      {row.news.kind === "agent_asked" && (
        <AgentAsked agent={row.item.id} appId={row.news.appId} />
      )}
      {(row.news.kind === "page_asked" || row.news.kind === "page_comment") && (
        <OfKnowledge row={row} />
      )}
      {row.news.kind === "costs_asked" && <CostsAsked />}
      {row.news.kind === "owner_offered" && <OwnerOffered by={row.news.by} />}
      {["sign_in", "signed_out"].includes(row.news.kind) && (
        <SignIn tool={row.item.id} />
      )}
    </section>
  );
}

/** It is read where it is added. */
function AgentAsked({
  agent,
  appId,
}: {
  agent: string;
  appId: string | undefined;
}) {
  const { go } = useParts();
  const { open } = useApps();
  return (
    <>
      <p>
        Read its instructions and its setup first. No work goes to it before it
        is added.
      </p>
      <div>
        <Button
          onClick={() => {
            if (appId) open(appId);
            go(
              `/arsenal?${new URLSearchParams({ agent, tab: "instructions" })}`,
            );
          }}
        >
          Look at it
        </Button>
      </div>
    </>
  );
}

/** A page, or one that is missing, which stands on the overview. */
function OfKnowledge({ row: { item, news } }: { row: NewsRow }) {
  const { go } = useParts();
  const { open } = useApps();
  const missing = news.kind === "page_asked";
  return (
    <>
      {missing && (
        <p>
          An agent can write a first draft from the code. You read it before
          anybody uses it.
        </p>
      )}
      <div>
        <Button
          onClick={() => {
            if (news.appId) open(news.appId);
            go(
              missing
                ? "/knowledge"
                : `/knowledge?${new URLSearchParams({ page: item.id })}`,
            );
          }}
        >
          {missing ? "Open Knowledge" : "Open the page"}
        </Button>
      </div>
    </>
  );
}

/** The right belongs to a role, so it is given where the roles stand. */
function CostsAsked() {
  const { go } = useParts();
  return (
    <>
      <p>
        Amounts are opened to a role, not to one person. Nothing changes until
        you do that.
      </p>
      <div>
        <Button onClick={() => go("/settings/people?tab=permissions")}>
          Open Permissions
        </Button>
      </div>
    </>
  );
}

/** Nothing changes until it is answered. Declining leaves everything as it is. */
function OwnerOffered({ by = "Whoever asks" }: { by: string | undefined }) {
  const { api } = useSession();
  const { ask, done } = useParts();
  const { busy, refused, run } = useRun();
  const answer = async (accepts: boolean) => {
    await api.request("/organisation/offer/answer", {
      method: "POST",
      body: { accepts },
    });
    done(
      accepts
        ? `You are the Owner now. ${by} is an Admin.`
        : `You declined. ${by} stays the Owner.`,
    );
  };
  return (
    <>
      <p>
        The Owner may do everything, also delete the organisation. When you
        accept, {by} becomes an Admin.
      </p>
      <div className={styles.answers}>
        <Button
          variant="main"
          onClick={() =>
            ask({
              title: "Become the Owner?",
              text: `${by} becomes an Admin. Only you can give it away again.`,
              confirmLabel: "Become the Owner",
              run: () => answer(true),
            })
          }
        >
          Accept
        </Button>
        <Button busy={busy} onClick={() => run(() => answer(false))}>
          Decline
        </Button>
      </div>
      {refused && <p role="alert">{refused}</p>}
    </>
  );
}

/** What the person does to be connected. The message goes away by itself. */
function SignIn({ tool }: { tool: string }) {
  const { checks, check, refused } = useToolChecks([tool]);
  return (
    <>
      <SettingsGroup>
        {checks.map((one) => (
          <ToolRow
            key={one.tool}
            check={one}
            onCheck={() => check([one.tool])}
          />
        ))}
      </SettingsGroup>
      {refused && <p role="alert">{refused}</p>}
    </>
  );
}
