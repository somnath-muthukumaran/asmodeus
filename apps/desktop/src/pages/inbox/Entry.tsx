import { Button, Icon, SettingsGroup } from "@asmodeus/ui";
import { useId } from "react";
import { useParts } from "../../parts/context.ts";
import { ToolRow } from "../../parts/tools/ToolRow.tsx";
import { useToolChecks } from "../../parts/tools/useToolChecks.ts";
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
      {row.news.kind === "costs_asked" && <CostsAsked />}
      {row.news.kind === "sign_in" && <SignIn tool={row.item.id} />}
    </section>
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
        <Button onClick={() => go("/settings/people")}>
          Open People and roles
        </Button>
      </div>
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
