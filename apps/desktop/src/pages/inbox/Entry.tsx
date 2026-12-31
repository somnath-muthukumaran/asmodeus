import { Icon, SettingsGroup } from "@asmodeus/ui";
import { useId } from "react";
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
      {row.news.kind === "sign_in" && <SignIn tool={row.item.id} />}
    </section>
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
