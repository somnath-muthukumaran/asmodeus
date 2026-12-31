import type {
  AppShort,
  InvitePeople,
  InviteRole,
  PersonRow,
  PersonShort,
} from "@asmodeus/contracts";
import { Button, Checkbox, Choice, TextArea } from "@asmodeus/ui";
import { useState } from "react";
import { roleNames } from "../../../app/words.ts";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import { emailsIn, inviteRoles } from "./words.ts";

type Form = { emails: string; role: InviteRole | ""; not: string[] };
const empty: Form = { emails: "", role: "", not: [] };

export function Invite({
  people,
  apps,
  sendsEmail,
  onShow,
  onInvited,
  onClose,
}: {
  people: readonly PersonRow[];
  apps: readonly AppShort[];
  sendsEmail: boolean;
  onShow: (id: string) => void;
  onInvited: (first: string | undefined) => void;
  onClose: () => void;
}) {
  const { me, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  // What was written stays when the window closes.
  const { value, change, clear } = useDraft<Form>(
    me.person.id,
    "settings/invite",
    empty,
  );
  const [tried, setTried] = useState(false);
  const { emails, error, here } = emailsIn(value.emails, people);
  const chosen = apps.filter((app) => !value.not.includes(app.id));
  // An app has to be there before somebody can work in it, not to be invited.
  const appsOk = !apps.length || chosen.length > 0;
  const send = () => {
    setTried(true);
    const { role } = value;
    if (error || !role || !appsOk) return;
    run(async () => {
      const invited = await api.request<PersonShort[]>("/people/invites", {
        method: "POST",
        body: {
          invites: emails.map((email) => ({
            email,
            role,
            ...(chosen.length && { appIds: chosen.map((app) => app.id) }),
          })),
        } satisfies InvitePeople,
      });
      clear();
      const who =
        emails.length > 1 ? `${emails.length} people` : (emails[0] ?? "");
      done(
        `Invited ${who} as ${roleNames[role]}. ${
          sendsEmail
            ? "An email goes to them now."
            : "This server sends no email, so tell them yourself."
        }`,
      );
      onInvited(invited[0]?.id);
    });
  };
  return (
    <FormDialog
      title="Invite people"
      description={
        sendsEmail
          ? "They get an email that says how to join."
          : "This server sends no email. Tell them to open the app and to sign in to your team server with this address."
      }
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!connection.wait) send();
          }}
        >
          <TextArea
            label="Email"
            hint="Several addresses with a comma or a new line between them."
            placeholder="name@company.com"
            rows={2}
            value={value.emails}
            onChange={(event) =>
              change({ ...value, emails: event.target.value })
            }
            {...((tried || here) && error && { error })}
          />
          {here && (
            <div>
              <Button onClick={() => onShow(here.id)}>Show {here.name}</Button>
            </div>
          )}
          <Choice
            small
            label="Role"
            options={inviteRoles.map(({ value, label }) => ({ value, label }))}
            value={value.role}
            onValueChange={(role) =>
              change({ ...value, role: role as InviteRole })
            }
            {...(tried && !value.role && { error: "Choose a role." })}
          />
          {apps.length > 0 && (
            <fieldset className={styles.checks}>
              <legend className={styles.heading}>Apps</legend>
              {apps.map((app) => (
                <Checkbox
                  key={app.id}
                  label={app.name}
                  checked={!value.not.includes(app.id)}
                  onCheckedChange={(on) =>
                    change({
                      ...value,
                      not: on
                        ? value.not.filter((id) => id !== app.id)
                        : [...value.not, app.id],
                    })
                  }
                />
              ))}
            </fieldset>
          )}
          {tried && !appsOk && (
            <p className={styles.refused} role="alert">
              Choose at least one app.
            </p>
          )}
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              variant="main"
              busy={busy}
              disabled={!!connection.wait}
            >
              {emails.length > 1
                ? `Send ${emails.length} invites`
                : "Send invite"}
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
