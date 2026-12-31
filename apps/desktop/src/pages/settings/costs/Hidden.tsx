import {
  type CostRequest,
  rolesWith,
  type UsagePanel,
} from "@asmodeus/contracts";
import { Button, PageState } from "@asmodeus/ui";
import { rolesInText, whoCan } from "../../../app/words.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";

/** For those who may not see amounts: if all is well, and whom to ask. */
export function Hidden() {
  const { me, done } = useParts();
  const { api, connection } = useSession();
  const usage = useLoaded<UsagePanel>("/usage", [
    "app",
    "organisation",
    "cost_line",
  ]);
  const { data: request, reload } = useLoaded<CostRequest>("/costs/request", [
    "person",
  ]);
  const { busy, refused, run } = useRun();
  const over = usage.data?.month.over;
  const set = async (asked: boolean) => {
    await api.request("/costs/request", { method: asked ? "PUT" : "DELETE" });
    reload();
  };
  const owners = rolesInText(rolesWith(me.access, "people", "edit"));
  return (
    <ListState
      loading={!usage.data && !usage.error}
      error={usage.error}
      onRetry={usage.reload}
      total={usage.data && 1}
      empty={{ title: "Costs" }}
      offline={connection.state !== "online"}
    >
      <section className={styles.part} aria-label="Budget">
        <PageState
          kind="empty"
          title={
            over
              ? "The limit of this month is reached"
              : "Your work is within budget"
          }
          text={`${whoCan(me.access, "costs", "view")} can see the amounts. ${whoCan(me.access, "people", "edit")} can open them to more roles.`}
          action={
            request?.at ? (
              <Button disabled={busy} onClick={() => run(() => set(false))}>
                Take the question back
              </Button>
            ) : (
              <Button
                disabled={busy || !request}
                onClick={() =>
                  run(async () => {
                    await set(true);
                    done("Your question is in their Inbox.", () => set(false));
                  })
                }
              >
                Ask {owners} to open them
              </Button>
            )
          }
        />
        {request?.at && (
          <p className={styles.text} role="status">
            You have asked to see them.
          </p>
        )}
        {refused && (
          <p className={styles.refused} role="alert">
            {refused}
          </p>
        )}
      </section>
    </ListState>
  );
}
