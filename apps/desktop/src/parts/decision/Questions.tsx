import { TextField, Written } from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useDraft } from "../../lib/drafts.ts";
import { useParts } from "../context.ts";
import { Card } from "./Card.tsx";
import styles from "./Decision.module.css";
import type { Ctx } from "./types.ts";

/** One field for each question of the agent. All have to be filled in. */
export function Questions({ ctx }: { ctx: Ctx }) {
  const { me } = useParts();
  const { facts, question, id } = ctx.decision;
  const asked = facts.length ? facts : [question];
  const draft = useDraft<string[]>(me.person.id, `decision/${id}/answers`, []);
  const [tried, setTried] = useState(false);
  const fields = useRef<(HTMLInputElement | null)[]>([]);

  const send = () => {
    const given = asked.map((_, at) => (draft.value[at] ?? "").trim());
    const empty = given.indexOf("");
    setTried(true);
    if (empty >= 0) {
      fields.current[empty]?.focus();
      return;
    }
    return { answer: given.join("\n") };
  };

  return (
    <Card
      ctx={ctx}
      body={{
        send,
        clear: draft.clear,
        show: ctx.answering && (
          <div className={styles.fields}>
            {asked.map((text, at) => (
              <TextField
                key={at}
                ref={(field) => {
                  fields.current[at] = field;
                }}
                label={<Written inline text={text} />}
                placeholder="Your answer"
                value={draft.value[at] ?? ""}
                {...(tried &&
                  !draft.value[at]?.trim() && { error: "Write an answer." })}
                onChange={(event) => {
                  const next = asked.map((_, i) => draft.value[i] ?? "");
                  next[at] = event.target.value;
                  draft.change(next);
                }}
              />
            ))}
          </div>
        ),
      }}
    />
  );
}
