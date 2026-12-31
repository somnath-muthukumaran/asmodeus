// Whom to invite, each with a role. It can be left out.
import {
  type InvitePeople,
  type InviteRole,
  may,
  type PersonShort,
} from "@asmodeus/contracts";
import { Button, Choice, PageState, TextField } from "@asmodeus/ui";
import { whoCan } from "../../app/words.ts";
import { useDraft } from "../../lib/drafts.ts";
import { useSession } from "../../lib/session.ts";
import { ActButton } from "../../parts/ActButton.tsx";
import { useParts } from "../../parts/context.ts";
import { useRun } from "../home/useRun.ts";
import styles from "./Setup.module.css";

type Row = { email: string; role: InviteRole };

const nobody: Row = { email: "", role: "developer" };

export const roles: { value: InviteRole; label: string }[] = [
  { value: "product", label: "Product" },
  { value: "design", label: "Design" },
  { value: "developer", label: "Developer" },
  { value: "qa", label: "QA" },
  { value: "lead", label: "Lead" },
];

const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

export function People({ onDone }: { onDone: () => void }) {
  const { me } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const rows = useDraft<Row[]>(me.person.id, "setup/people", [nobody]);
  const filled = rows.value
    .map((row) => ({ ...row, email: row.email.trim() }))
    .filter((row) => row.email);
  const ok = filled.length > 0 && filled.every((row) => isEmail(row.email));
  const change = (at: number, part: Partial<Row>) =>
    rows.change(
      rows.value.map((row, i) => (i === at ? { ...row, ...part } : row)),
    );
  const send = () =>
    run(async () => {
      await api.request<PersonShort[]>("/people/invites", {
        method: "POST",
        body: { invites: filled } satisfies InvitePeople,
      });
      rows.clear();
      onDone();
    });

  const mayInvite = may(me, "people", "edit");
  return (
    <form
      className={styles.group}
      style={{ gap: "1.25rem" }}
      onSubmit={(event) => {
        event.preventDefault();
        if (ok && connection.wait === undefined) send();
      }}
    >
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          Invite your team
        </h1>
        <p className={styles.text}>
          Roles decide what each person sees and signs. You can leave this out
          and work alone.
        </p>
      </div>
      {!mayInvite ? (
        <PageState
          kind="view_only"
          text={`${whoCan(me.access, "people", "edit")} can invite people.`}
        />
      ) : (
        <>
          {rows.value.map((row, at) => (
            <div key={at} className={styles.group}>
              <TextField
                label={at ? `Email ${at + 1}` : "Email"}
                type="email"
                placeholder="name@company.com"
                value={row.email}
                onChange={(event) => change(at, { email: event.target.value })}
              />
              <Choice
                small
                label={at ? `Role of person ${at + 1}` : "Role"}
                options={roles}
                value={row.role}
                onValueChange={(role) =>
                  change(at, { role: role as InviteRole })
                }
              />
            </div>
          ))}
          <div>
            <Button
              disabled={rows.value.length >= 50}
              onClick={() => rows.change([...rows.value, nobody])}
            >
              Add another
            </Button>
          </div>
          <p className={styles.hint}>
            Asmodeus runs only on this computer so far and sends no email. The
            invitations are kept, and can be sent when your team has a server.
          </p>
        </>
      )}
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
      <div className={styles.buttons}>
        {mayInvite && (
          <ActButton
            type="submit"
            variant="main"
            busy={busy}
            disabled={!ok || connection.wait !== undefined}
          >
            {filled.length === 1
              ? "Keep 1 invitation"
              : `Keep ${filled.length || ""} invitations`.replace("  ", " ")}
          </ActButton>
        )}
        <Button variant={mayInvite ? "quiet" : "main"} onClick={onDone}>
          {mayInvite ? "Skip for now" : "Continue"}
        </Button>
      </div>
    </form>
  );
}
