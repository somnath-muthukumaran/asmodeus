// Proposed texts of files with rules. An agent only proposes them, so each is
// read apart, and only the yes of a person puts it into the code.
import type {
  ProposedRuleChange,
  RepositoryCommit,
  Role,
} from "@asmodeus/contracts";
import { Button, ChangeLines, Flag, PreviewBox, visible } from "@asmodeus/ui";
import { useState } from "react";
import { ApiError } from "../../app/api.ts";
import { roleNames } from "../../app/words.ts";
import { useSession } from "../../lib/session.ts";
import { diffOf } from "../../pages/tickets/ticket/changes/facts.ts";
import { plain } from "../asking.tsx";
import { useParts } from "../context.ts";
import styles from "./Accept.module.css";

const states = {
  proposed: { tone: "warn", word: "Proposed" },
  accepted: { tone: "good", word: "Accepted" },
  in_code: { tone: "good", word: "In the code" },
} as const;

export const ruleWarning =
  "This sets rules for agents, tests or pipelines. Tests and review run again, and this card comes back.";

const who = (roles: Role[]) => {
  const names = roles.map((role) => roleNames[role]);
  const last = names.pop();
  if (!last) return "Nobody is named to approve it";
  return `${names.length ? `${names.join(", ")} or ${last}` : last} may approve it`;
};

export function RuleChanges({
  ticketId,
  all,
  commits,
  may,
  reload,
}: {
  ticketId: string;
  all: ProposedRuleChange[];
  /** The code of the card. */
  commits: RepositoryCommit[];
  /** The person may say yes now. */
  may: boolean;
  reload: () => void;
}) {
  const { me, ask } = useParts();
  const { outbox, connection } = useSession();
  const [said, setSaid] = useState<string>();
  if (!all.length) return null;
  const open = all.filter((one) => one.state === "proposed");
  const word = open.length > 1 ? "Put these texts in" : "Put this text in";

  const put = () => {
    // What was shown when it was pressed, whatever comes in meanwhile.
    const body = {
      ticketId,
      changeIds: open.map((one) => one.id),
      commits,
    };
    setSaid(undefined);
    ask({
      title: `${word}?`,
      text: ruleWarning,
      confirmLabel: word,
      run: async () => {
        try {
          await outbox.command(
            "/commands/change-rules",
            body,
            "The yes to a new rule",
          );
        } catch (reason) {
          setSaid(
            reason instanceof ApiError && reason.code === "out_of_date"
              ? "The text has changed since you looked. Look at it again."
              : plain(reason),
          );
        }
        reload();
      },
    });
  };

  return (
    <PreviewBox label="Files with rules" padded>
      {all.map((one) => (
        <article
          key={one.id}
          className={styles.rule}
          aria-label={visible(one.change.path)}
        >
          <p className={styles.line}>
            <strong className={styles.path}>{visible(one.change.path)}</strong>
            <Flag {...states[one.state]} />
          </p>
          <p>{visible(one.change.why)}</p>
          <ChangeLines
            label={`Proposed text of ${visible(one.change.path)}`}
            lines={diffOf(one.change.before ?? "", one.change.text)}
          />
          {!me.alone && one.state === "proposed" && (
            <p className={styles.quiet}>{who(one.mayApprove)}</p>
          )}
        </article>
      ))}
      {may && open.length > 0 && (
        <>
          <p className={styles.quiet}>{ruleWarning}</p>
          <p className={styles.line}>
            <Button onClick={put} disabled={connection.state !== "online"}>
              {word}
            </Button>
          </p>
        </>
      )}
      {said && <p role="alert">{said}</p>}
    </PreviewBox>
  );
}
