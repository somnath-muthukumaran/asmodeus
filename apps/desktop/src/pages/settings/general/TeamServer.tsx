// Where the data lives, and the way from one place to the other.
import type { General, Move, MovePage, SignInWay } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  Icon,
  Loading,
  SettingsGroup,
  Spinner,
  TextField,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import {
  joinTeamServer,
  leaveTeamServer,
  openSignIn,
} from "../../../shell/index.ts";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import own from "./General.module.css";
import { hostText, staysHere, steps } from "./words.ts";

const lookEvery = 1000;

export function TeamServer({
  now,
  owner,
  reload,
}: {
  now: General;
  owner: boolean;
  reload: () => void;
}) {
  const { api, connection } = useSession();
  const { ask, address, go } = useParts();
  const { data: move, error, reload: look } = useLoaded<Move>("/move", []);
  const { busy, refused, run } = useRun();
  const [open, setOpen] = useState(false);
  const step = move?.step ?? "none";
  const moving = step !== "none" && step !== "moved";

  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(look, lookEvery);
    return () => clearInterval(timer);
  }, [moving, look]);
  // At its end the settings say something else.
  const before = useRef(step);
  useEffect(() => {
    if (before.current !== step) reload();
    before.current = step;
  }, [step, reload]);

  const send = (method: string, path: string, body?: unknown) =>
    run(async () => {
      try {
        await api.request(path, {
          method,
          ...(body !== undefined && { body }),
        });
      } finally {
        look();
      }
    });

  // The link of the sign-in comes back here, from an email or the browser.
  const link = new URLSearchParams(address.split("?")[1]).get("link");
  useEffect(() => {
    if (!link || !move) return;
    go("/settings/general", true);
    send("POST", "/move/sign-in/finish", { link });
  }, [link, !!move]);

  const team = now.storage === "team_server" && step !== "moved";
  const back = () =>
    ask({
      title: "Move everything to this computer?",
      text: "The team server stops being used. Inbox cards, decisions and Running stop reaching other people, and everybody but you is deactivated. Saved work of agents on other computers stays there.",
      confirmLabel: "Move it here",
      danger: true,
      run: () => send("POST", "/move/back"),
    });

  return (
    <SettingsGroup heading="Team server">
      <div className={own.pad}>
        <Choice
          label="Where the data lives"
          readOnly={!owner || !move || step !== "none"}
          value={team || (step === "moved" && !move?.back) ? "team" : "local"}
          onValueChange={(value) => (value === "team" ? setOpen(true) : back())}
          options={[
            {
              value: "local",
              label: "Local only",
              lines: [
                "The data stays on each computer. Nothing is shared between people.",
              ],
            },
            {
              value: "team",
              label: "A team server",
              lines: [
                "The data is on your own server. Inbox, decisions and Running are shared.",
              ],
            },
          ]}
        />
        {!owner && (
          <p className={styles.small}>Only the Owner can change this.</p>
        )}
        {!move && !error && <Loading text="Loading…" />}
        {error && (
          <p className={styles.refused} role="alert">
            {error}
          </p>
        )}
        {step === "none" && team && (
          <p className={styles.text}>
            {move?.address && (
              <>
                <span className={own.place}>{hostText(move.address)}</span>
                {" · "}
              </>
            )}
            {connection.state === "online" ? "Connected" : "Not connected"}
          </p>
        )}
        {step === "none" && move?.problem && (
          <p className={styles.refused} role="alert">
            {move.problem}
          </p>
        )}
        {move && moving && <Going move={move} busy={busy} send={send} />}
        {move && step === "moved" && <Moved move={move} />}
        {move?.oldData && (
          <OldData of={move} remove={() => send("DELETE", "/move/old-data")} />
        )}
        {refused && (
          <p className={styles.refused} role="alert">
            {refused}
          </p>
        )}
      </div>
      {open && (
        <Begin
          onClose={() => setOpen(false)}
          onBegun={() => {
            setOpen(false);
            look();
          }}
        />
      )}
    </SettingsGroup>
  );
}

function Stays() {
  return (
    <div className={styles.part}>
      <h3 className={styles.question}>What is not moved</h3>
      <ul className={own.list}>
        {staysHere.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/** Asks for the address and the code of the server. */
function Begin({
  onClose,
  onBegun,
}: {
  onClose: () => void;
  onBegun: () => void;
}) {
  const { api } = useSession();
  const { me } = useParts();
  const { busy, refused, run } = useRun();
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState(me.person.email);
  const [wrong, setWrong] = useState(false);
  const missing = !address.trim() || !code.trim() || !email.trim();
  return (
    <FormDialog
      title="Move to a team server"
      description="Agents stop first. Then everything is copied and compared, and you sign in there. Only then it switches over. Until that moment you can break it off."
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (missing) return setWrong(true);
            run(async () => {
              await api.request("/move", {
                method: "POST",
                body: { address, code, email },
              });
              onBegun();
            });
          }}
        >
          <TextField
            label="Address of the team server"
            placeholder="https://asmodeus.company.com"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <TextField
            label="Set-up code"
            hint="Made on the server itself with “asmodeus-server setup-code”. It works for 24 hours."
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <TextField
            label="Your email"
            type="email"
            autoComplete="email"
            hint="With this address you sign in there."
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Stays />
          {((wrong && missing) || refused) && (
            <p className={styles.refused} role="alert">
              {wrong && missing ? "All three are needed." : refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button type="submit" variant="main" busy={busy}>
              Begin the move
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}

type Send = (method: string, path: string, body?: unknown) => void;

/** How far the move is, and what the person does next. */
function Going({
  move,
  busy,
  send,
}: {
  move: Move;
  busy: boolean;
  send: Send;
}) {
  const all = steps(move.back);
  const at = all.findIndex((one) => one.step === move.step);
  // The person has to do something at these, so nothing turns there.
  const waits = move.step === "sign_in" || move.step === "ready";
  const now = all[at];
  return (
    <div className={styles.asked}>
      <p className={styles.question}>
        {move.back
          ? "Moving to this computer"
          : `Moving to ${hostText(move.address ?? "the team server")}`}
      </p>
      <p className={styles.small}>
        Nothing can be changed until this is over. You can break it off before
        it switches over.
      </p>
      <ol className={own.steps}>
        {all.map((one, i) => (
          <li
            key={one.step}
            className={i > at ? own.later : undefined}
            aria-current={i === at ? "step" : undefined}
          >
            {i === at && !waits ? (
              <Spinner />
            ) : i < at ? (
              <Icon name="approve" />
            ) : (
              <span className={own.dot} aria-hidden="true" />
            )}
            {i < at ? one.done : one.doing}
          </li>
        ))}
      </ol>
      <p className={own.unseen} role="status">
        {now?.doing}
      </p>
      {move.problem && (
        <p className={styles.refused} role="alert">
          {move.problem}
        </p>
      )}
      {move.step === "sign_in" && <Prove move={move} />}
      <div className={styles.buttons}>
        {!(move.back && move.step === "finishing") && (
          <Button onClick={() => send("DELETE", "/move")}>Break it off</Button>
        )}
        {move.step === "ready" && (
          <Button
            variant="main"
            busy={busy}
            onClick={() => send("POST", "/move/finish")}
          >
            Switch over
          </Button>
        )}
      </div>
    </div>
  );
}

const names: Record<SignInWay, string> = {
  github: "GitHub",
  company: "your company account",
  email: "a link by email",
};

/** Whoever cannot sign in there would lock themselves out. */
function Prove({ move: { ways, email } }: { move: Move }) {
  const { api } = useSession();
  const { busy, refused, run } = useRun();
  const [sent, setSent] = useState<SignInWay>();
  const begin = (way: SignInWay) =>
    run(async () => {
      const { page } = await api.request<MovePage>("/move/sign-in", {
        method: "POST",
        body: { way },
      });
      if (page) await openSignIn(page);
      setSent(way);
    });
  return (
    <>
      <p className={styles.text}>
        Sign in there once as {email}, so that you are sure to get in later.
      </p>
      <div className={styles.buttons}>
        {ways?.ways.map((way) => (
          <Button key={way} busy={busy} onClick={() => begin(way)}>
            {way === "email" && sent === "email"
              ? "Send a new link"
              : `Use ${way === "company" ? (ways.company?.name ?? names.company) : names[way]}`}
          </Button>
        ))}
      </div>
      {sent && (
        <p className={styles.text} role="status">
          {sent === "email"
            ? `A link is on its way to ${email}. Open it on this computer. It works once, for 15 minutes.`
            : "Go on in your browser. It brings you back here."}
        </p>
      )}
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
    </>
  );
}

/** The app may still stand on the side that can only be read. */
function Moved({ move: { back, address = "" } }: { move: Move }) {
  const { busy, refused, run } = useRun();
  return (
    <div className={styles.asked}>
      <p className={styles.question} role="status">
        {back
          ? "Everything is on this computer now"
          : `Everything is at ${hostText(address)} now`}
      </p>
      <p className={styles.small}>
        {back
          ? "The team server can only be read from now on."
          : "What is on this computer can only be read, so that there are never two copies in use."}
      </p>
      <div className={styles.buttons}>
        <Button
          variant="main"
          busy={busy}
          onClick={() =>
            run(() => (back ? leaveTeamServer() : joinTeamServer(address)))
          }
        >
          {back ? "Go on on this computer" : "Go to the team server"}
        </Button>
      </div>
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
    </div>
  );
}

function OldData({ of, remove }: { of: Move; remove: () => void }) {
  const { ask } = useParts();
  const { oldData } = of;
  if (!oldData) return null;
  return (
    <div className={styles.part}>
      <h3 className={styles.question}>The old copy on this computer</h3>
      <p className={styles.small}>
        It can only be read, and nothing uses it. It is in{" "}
        <span className={own.place}>{oldData.folder}</span>:{" "}
        {oldData.names.join(", ")}.
      </p>
      <div>
        <Button
          onClick={() =>
            ask({
              title: "Delete the old copy on this computer?",
              text: `What is at ${of.address ? hostText(of.address) : "the team server"} stays. The old copy cannot be brought back.`,
              confirmLabel: "Delete the old copy",
              danger: true,
              run: remove,
            })
          }
        >
          Delete the old copy
        </Button>
      </div>
      <Stays />
    </div>
  );
}
