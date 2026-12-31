// What comes before the app on a team server: signing in, and joining.
import { Button, EmptyState, Logo } from "@asmodeus/ui";
import { useState } from "react";
import type { Api } from "../../app/api.ts";
import type { Question } from "../../parts/context.ts";
import { leaveTeamServer } from "../../shell/index.ts";
import { Choose } from "./Choose.tsx";
import styles from "./Setup.module.css";
import { SignIn } from "./SignIn.tsx";

const leaving = {
  title: "Work alone on this computer?",
  text: "The app leaves the team server. What is there stays there, and you can connect again at any time.",
  confirmLabel: "Work alone",
  run: () => leaveTeamServer(),
};

/** The address may be wrong, so there is a way back from here. */
export function NoTeamServer({
  team,
  ask,
}: {
  team: string;
  ask: (question: Question) => void;
}) {
  return (
    <EmptyState
      role="alert"
      title={`${team.replace(/^https?:\/\//, "")} does not answer`}
      text="Check your connection. If the address is wrong, go back and enter it again."
      action={<Button onClick={() => ask(leaving)}>Leave this server</Button>}
    />
  );
}

export function Entrance({
  api,
  gate,
  team,
  enter,
  ask,
}: {
  api: Api;
  gate: "sign_in" | "join";
  team: string | undefined;
  /** Asks the server anew who is here. */
  enter: () => void;
  ask: (question: Question) => void;
}) {
  // An address that nobody invited has no session, so only this page knows it.
  const [stranger, setStranger] = useState<string>();
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Logo label="Asmodeus" className={styles.logo ?? ""} />
        <Button variant="quiet" onClick={() => ask(leaving)}>
          Work alone on this computer
        </Button>
      </header>
      <div className={styles.content} style={{ maxWidth: "35rem" }}>
        {gate === "join" || stranger ? (
          <Choose
            api={api}
            stranger={stranger}
            ask={ask}
            onJoined={enter}
            onCreate={leaveTeamServer}
            onSignedOut={() => {
              setStranger(undefined);
              enter();
            }}
          />
        ) : (
          <SignIn
            api={api}
            team={team}
            onSignedIn={enter}
            onStranger={setStranger}
          />
        )}
      </div>
    </div>
  );
}
