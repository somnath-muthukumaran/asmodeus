import type {
  SignedIn,
  SignInStarted,
  SignInWay,
  SignInWays,
} from "@asmodeus/contracts";
import { Button, Loading, PageState, TextField } from "@asmodeus/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "../../app/api.ts";
import { plain } from "../../parts/asking.tsx";
import { openSignIn, watchLinks } from "../../shell/index.ts";
import styles from "./Setup.module.css";

const names: Record<SignInWay, string> = {
  github: "GitHub",
  company: "your company account",
  email: "a link by email",
};

const listed = (ways: string[]) =>
  ways.length < 2
    ? ways.join("")
    : `${ways.slice(0, -1).join(", ")} or ${ways.at(-1)}`;

export function SignIn({
  api,
  team,
  onSignedIn,
  onStranger,
}: {
  api: Api;
  team: string | undefined;
  onSignedIn: () => void;
  /** Signed in with an address that nobody has invited. */
  onStranger: (email: string) => void;
}) {
  const [ways, setWays] = useState<SignInWays>();
  const [away, setAway] = useState<string>();
  const [email, setEmail] = useState("");
  const [wrong, setWrong] = useState<string>();
  const [busy, setBusy] = useState<SignInWay | "link" | "code">();
  /** What the person has to do now: read an email, or go to the browser. */
  const [waits, setWaits] = useState<SignInWay>();
  const [coded, setCoded] = useState(false);
  // Only together with a link does it sign in. It stays in memory.
  const secret = useRef<string>(undefined);
  const title = useRef<HTMLHeadingElement>(null);

  const load = useCallback(() => {
    setAway(undefined);
    api
      .request<SignInWays>("/sign-in")
      .then(setWays, (reason) => setAway(plain(reason)));
  }, [api]);
  useEffect(load, [load]);

  const finish = async (link: string) => {
    if (!secret.current) {
      setWrong(
        "This link belongs to a sign-in that is over. Ask for a new one.",
      );
      return;
    }
    setBusy("link");
    setWrong(undefined);
    try {
      const { session, email } = await api.request<SignedIn>(
        "/sign-in/finish",
        { method: "POST", body: { secret: secret.current, link } },
      );
      secret.current = undefined;
      if (session) onSignedIn();
      else onStranger(email);
    } catch (reason) {
      setWaits(undefined);
      setWrong(plain(reason));
    }
    setBusy(undefined);
  };
  const latest = useRef(finish);
  latest.current = finish;
  useEffect(
    () =>
      watchLinks((page) => {
        const { pathname, searchParams } = new URL(page, "https://app.invalid");
        const link = searchParams.get("link");
        if (pathname === "/sign-in" && link) void latest.current(link);
      }),
    [],
  );

  const written = email.trim();
  const host = written.split("@")[1]?.toLowerCase();
  const company = ways?.company;
  const ofCompany = !!host && !!company?.domains.includes(host);
  const has = (way: SignInWay) => !!ways?.ways.includes(way);

  const begin = async (way: SignInWay) => {
    if (busy) return;
    setWrong(undefined);
    setBusy(way);
    try {
      const { secret: kept, page } = await api.request<SignInStarted>(
        "/sign-in",
        {
          method: "POST",
          body: {
            way,
            computer: "This computer",
            ...(way === "email" && { email: written }),
          },
        },
      );
      secret.current = kept;
      if (page) await openSignIn(page);
      setWaits(way);
      title.current?.focus();
    } catch (reason) {
      setWrong(typeof reason === "string" ? reason : plain(reason));
    }
    setBusy(undefined);
  };
  const byEmail = () => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(written)) {
      setWrong("Enter a full email address, such as name@company.com.");
    } else void begin(ofCompany ? "company" : "email");
  };

  const where = team?.replace(/^https?:\/\//, "");
  return (
    <>
      <div className={styles.words}>
        <h1 ref={title} className={styles.title} tabIndex={-1}>
          Sign in to Asmodeus
        </h1>
        {ways && ways.ways.length > 0 && (
          <p className={styles.text}>
            There is no password. Use{" "}
            {listed(ways.ways.map((way) => names[way]))}.
          </p>
        )}
        {where && <p className={styles.hint}>Team server: {where}</p>}
      </div>
      {coded ? (
        <ByCode
          busy={busy === "code"}
          onBack={() => {
            setCoded(false);
            setWrong(undefined);
          }}
          onCode={async (code) => {
            setBusy("code");
            setWrong(undefined);
            try {
              await api.request<SignedIn>("/sign-in/code", {
                method: "POST",
                body: { code, computer: "This computer" },
              });
              onSignedIn();
            } catch (reason) {
              setWrong(plain(reason));
            }
            setBusy(undefined);
          }}
        />
      ) : away ? (
        <PageState
          kind="error"
          text={away}
          action={<Button onClick={load}>Try again</Button>}
        />
      ) : !ways ? (
        <Loading text="Loading…" />
      ) : ways.ways.length === 0 ? (
        <PageState
          kind="error"
          text="Nobody can sign in to this server yet. Whoever set it up has to choose how."
          action={<Button onClick={load}>Try again</Button>}
        />
      ) : waits ? (
        <div className={styles.ask}>
          <p className={styles.text} role="status">
            {waits === "email" ? (
              <>
                If <b>{written}</b> was invited, a link is on its way there.
                Open it on this computer. It works once, for 15 minutes.
              </>
            ) : (
              `Go on in your browser. It brings you back here when you have signed in with ${waits === "company" ? (company?.name ?? names.company) : names[waits]}.`
            )}
          </p>
          <div className={styles.buttons}>
            <Button busy={busy === waits} onClick={() => void begin(waits)}>
              {waits === "email" ? "Send a new link" : "Open the page again"}
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                secret.current = undefined;
                setWaits(undefined);
                setWrong(undefined);
              }}
            >
              {waits === "email" ? "Use another email" : "Sign in another way"}
            </Button>
          </div>
        </div>
      ) : (
        <form
          className={styles.group}
          style={{ gap: "1rem" }}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            byEmail();
          }}
        >
          {has("github") && (
            <Button
              busy={busy === "github"}
              onClick={() => void begin("github")}
            >
              Continue with GitHub
            </Button>
          )}
          {has("company") && (
            <Button
              busy={busy === "company"}
              onClick={() => void begin("company")}
            >
              Continue with {company?.name ?? "your company account"}
            </Button>
          )}
          {has("email") && (
            <>
              <TextField
                label="Work email"
                type="email"
                autoComplete="email"
                placeholder="name@company.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setWrong(undefined);
                }}
              />
              {ofCompany && (
                <p className={styles.text} role="status">
                  {host} signs in with {company?.name}.
                </p>
              )}
              <Button
                type="submit"
                variant="main"
                busy={busy === "email" || (ofCompany && busy === "company")}
              >
                {ofCompany
                  ? `Continue to ${company?.name}`
                  : "Email me a sign-in link"}
              </Button>
            </>
          )}
          <p className={styles.hint}>
            You stay signed in on this computer for {ways.days} days after you
            last used it.
          </p>
        </form>
      )}
      {!coded && !waits && ways && (
        <div>
          <Button
            variant="quiet"
            onClick={() => {
              setCoded(true);
              setWrong(undefined);
            }}
          >
            Use a code from the server
          </Button>
        </div>
      )}
      {busy === "link" && <Loading text="Signing in…" />}
      {wrong && (
        <p className={styles.error} role="alert">
          {wrong}
        </p>
      )}
    </>
  );
}

/** For an Owner who has no other way in. */
function ByCode({
  busy,
  onCode,
  onBack,
}: {
  busy: boolean;
  onCode: (code: string) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  return (
    <form
      className={styles.ask}
      onSubmit={(event) => {
        event.preventDefault();
        if (code.trim() && !busy) onCode(code);
      }}
    >
      <TextField
        autoFocus
        label="Code from the server"
        hint="Whoever runs the server makes it there with “asmodeus-server let-in” and the email of an Owner. It works once, for 24 hours."
        autoComplete="off"
        spellCheck={false}
        value={code}
        onChange={(event) => setCode(event.target.value)}
      />
      <div className={styles.buttons}>
        <Button
          type="submit"
          variant="main"
          disabled={!code.trim()}
          busy={busy}
        >
          Sign in
        </Button>
        <Button variant="quiet" onClick={onBack}>
          Sign in another way
        </Button>
      </div>
    </form>
  );
}
