import { Button, TextField, Written } from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useDraft } from "../../lib/drafts.ts";
import { useParts } from "../context.ts";
import { Card } from "./Card.tsx";
import styles from "./Decision.module.css";
import type { Ctx } from "./types.ts";

/** One field for each question of the agent. All have to be filled in. */
export function Questions({ ctx }: { ctx: Ctx }) {
  const { me } = useParts();
  const { questions, question, id } = ctx.decision;
  const asked = questions ?? [{ text: question, answers: [] }];
  const draft = useDraft<string[]>(me.person.id, `decision/${id}/answers`, []);
  const [tried, setTried] = useState(false);
  const fields = useRef<(HTMLInputElement | null)[]>([]);

  const write = (at: number, answer: string) =>
    draft.change(
      asked.map((_, i) => (i === at ? answer : (draft.value[i] ?? ""))),
    );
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
            {asked.map(({ text, answers }, at) => (
              <div key={at} className={styles.asked}>
                <TextField
                  ref={(field) => {
                    fields.current[at] = field;
                  }}
                  label={<Written inline text={text} />}
                  placeholder="Your answer"
                  value={draft.value[at] ?? ""}
                  {...(tried &&
                    !draft.value[at]?.trim() && { error: "Write an answer." })}
                  onChange={(event) => write(at, event.target.value)}
                />
                {answers.length > 0 && (
                  <fieldset
                    aria-label={`Answers to choose from: ${text}`}
                    className={styles.answers}
                  >
                    {answers.map((answer) => (
                      <Button
                        key={answer}
                        aria-pressed={draft.value[at] === answer}
                        onClick={() => write(at, answer)}
                      >
                        {answer}
                      </Button>
                    ))}
                  </fieldset>
                )}
              </div>
            ))}
          </div>
        ),
      }}
    />
  );
}
