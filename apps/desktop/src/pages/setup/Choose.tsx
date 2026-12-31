import type { Computers, Invitation } from "@asmodeus/contracts";
import { Button, Loading, PageState } from "@asmodeus/ui";
import { useCallback, useEffect, useState } from "react";
import type { Api } from "../../app/api.ts";
import { usePrefs } from "../../app/prefs.ts";
import { roleNames } from "../../app/words.ts";
import { plain } from "../../parts/asking.tsx";
import type { Question } from "../../parts/context.ts";
import { Time } from "../../parts/time.tsx";
import styles from "./Setup.module.css";

type Found = { email: string; computer?: string; invitations: Invitation[] };

export function Choose({
  api,
  stranger,
  ask,
  onJoined,
  onCreate,
  onSignedOut,
}: {
  api: Api;
  /** An address that nobody has invited. It is not signed in. */
  stranger: string | undefined;
  ask: (question: Question) => void;
  onJoined: () => void;
  onCreate: () => Promise<void>;
  onSignedOut: () => void;
}) {
  const [found, setFound] = useState<Found | undefined>(
    stranger ? { email: stranger, invitations: [] } : undefined,
  );
  const [away, setAway] = useState<string>();
  const load = useCallback(async () => {
    if (stranger) return;
    setAway(undefined);
    try {
      const [{ email, computers }, invitations] = await Promise.all([
        api.request<Computers>("/computers"),
        api.request<Invitation[]>("/invitations"),
      ]);
      const here = computers.find((one) => one.current)?.id;
      setFound({ email, ...(here && { computer: here }), invitations });
    } catch (reason) {
      setAway(plain(reason));
    }
  }, [api, stranger]);
  useEffect(() => {
    void load();
  }, [load]);

  if (away) {
    return (
      <PageState
        kind="error"
        text={away}
        action={<Button onClick={() => void load()}>Try again</Button>}
      />
    );
  }
  if (!found) return <Loading text="Loading…" />;
  const { email, computer, invitations } = found;

  const signOut = async () => {
    if (computer) {
      await api.request(`/computers/${encodeURIComponent(computer)}`, {
        method: "DELETE",
      });
    }
    onSignedOut();
  };

  return (
    <>
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          Choose an organisation
        </h1>
        <p className={styles.text}>
          Signed in as <b>{email}</b>.{" "}
          {invitations.length > 0
            ? "Join one you were invited to, or create your own."
            : "You can create your own."}
        </p>
      </div>
      {invitations.length > 0 ? (
        <section className={styles.group} aria-label="Invitations">
          <h2 className={styles.hint}>Invitations · {invitations.length}</h2>
          <ul className={styles.offers}>
            {invitations.map((one) => (
              <Offer
                key={one.id}
                api={api}
                invitation={one}
                onJoined={onJoined}
                onDecline={() =>
                  ask({
                    title: `Decline the invitation to ${one.organisation}?`,
                    text: `${one.invitedBy ?? "Whoever invited you"} is told that you declined. You need a new invitation to join later.`,
                    confirmLabel: "Decline invitation",
                    danger: true,
                    run: async () => {
                      await api.request(
                        `/invitations/${encodeURIComponent(one.id)}`,
                        { method: "POST", body: { joins: false } },
                      );
                      await load();
                    },
                  })
                }
              />
            ))}
          </ul>
        </section>
      ) : (
        <p className={styles.none}>
          No invitations for {email}. If your team already uses Asmodeus, ask an
          admin to invite this email.
        </p>
      )}
      <section className={styles.offer} aria-label="Create a new organisation">
        <div className={styles.about}>
          <strong>Create a new organisation</strong>
          <span className={styles.hint}>
            It is on this computer. Set up apps, connect your AI providers and
            invite your team.
          </span>
        </div>
        <Button
          onClick={() =>
            ask({
              title: "Create your own organisation?",
              text: "The app leaves this team server and works on this computer. Your invitations stay, and you can connect again at any time.",
              confirmLabel: "Create my own",
              run: onCreate,
            })
          }
        >
          Create
        </Button>
      </section>
      <div>
        <Button
          variant="quiet"
          onClick={() =>
            stranger
              ? onSignedOut()
              : ask({
                  title: `Sign out of ${email}?`,
                  text: "You go back to sign-in and can use another account. Invitations stay waiting for this address.",
                  confirmLabel: "Sign out",
                  run: signOut,
                })
          }
        >
          Use a different account
        </Button>
      </div>
    </>
  );
}

function Offer({
  api,
  invitation: { id, organisation, invitedBy, role, at, apps },
  onJoined,
  onDecline,
}: {
  api: Api;
  invitation: Invitation;
  onJoined: () => void;
  onDecline: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  // The id of an invitation is that of the person who joins with it.
  const [, save] = usePrefs(id);
  const join = async () => {
    setBusy(true);
    setRefused(undefined);
    try {
      // The app may start anew before the answer is here.
      save({ setup: 1, joined: true });
      await api.request(`/invitations/${encodeURIComponent(id)}`, {
        method: "POST",
        body: { joins: true },
      });
      onJoined();
    } catch (reason) {
      save({ setup: undefined, joined: undefined });
      setRefused(plain(reason));
      setBusy(false);
    }
  };
  return (
    <li className={styles.offer}>
      <div className={styles.about}>
        <strong>{organisation}</strong>
        <span className={styles.hint}>
          Invited{invitedBy && ` by ${invitedBy}`} as {roleNames[role]}
          {at && (
            <>
              {" · "}
              <Time at={at} />
            </>
          )}
          {` · ${apps} ${apps === 1 ? "app" : "apps"}`}
        </span>
        {refused && (
          <span className={styles.error} role="alert">
            {refused}
          </span>
        )}
      </div>
      <div className={styles.buttons}>
        <Button
          variant="quiet"
          aria-label={`Decline ${organisation}`}
          onClick={onDecline}
        >
          Decline
        </Button>
        <Button
          aria-label={`Join ${organisation}`}
          busy={busy}
          onClick={() => void join()}
        >
          Join
        </Button>
      </div>
    </li>
  );
}
