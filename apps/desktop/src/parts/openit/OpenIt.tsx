// The button that starts the result of a ticket on this computer, and the dialog
// that says how far it is. Nothing is opened in the browser without a press.
import type { Opening, Ticket } from "@asmodeus/contracts";
import { Button, Dialog, Loading, visible } from "@asmodeus/ui";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useSession } from "../../lib/session.ts";
import {
  canKeepKeys,
  lendTestKeys,
  openAddress,
  type TestKey,
  testKeys,
} from "../../shell/index.ts";
import { plain } from "../asking.tsx";
import type { Answers } from "../decision/types.ts";
import styles from "./OpenIt.module.css";
import { Emails, Messages } from "./Services.tsx";
import { TestKeys } from "./TestKeys.tsx";

/** Only an app on this computer is handed to the browser. */
export const onThisComputer = (address: string) =>
  /^https?:\/\/(localhost|127\.0\.0\.1):\d{1,5}(\/[^\s\\]*)?$/.test(address);

/** Milliseconds until it is asked again. */
const again = { starting: 1000, open: 10_000, trying: 2000 };

/** What was not real in a result that was opened, a sentence each. */
export const notReal = ({
  missing,
  standIns = [],
  elsewhere = [],
}: Pick<Opening, "missing" | "standIns" | "elsewhere">) => [
  ...(missing.length
    ? [
        `Not real here: ${visible(missing.join(", "))} ${missing.length === 1 ? "has" : "have"} no value on this computer.`,
      ]
    : []),
  ...(standIns.length
    ? [
        `Not real here: ${visible(standIns.join(", "))} could not run on this computer, so ${standIns.length === 1 ? "its description answers" : "their descriptions answer"}.`,
      ]
    : []),
  ...(elsewhere.length
    ? [
        `${visible(elsewhere.join(", "))} could not run on this computer, so ${elsewhere.length === 1 ? "its test environment answers" : "their test environments answer"}. What you do here may reach ${elsewhere.length === 1 ? "it" : "them"}.`,
      ]
    : []),
];

export function OpenIt({
  ticketId,
  number,
  word = "Open it",
  main = false,
  closeWord = "Close and decide",
  onProof,
  onNotReal,
  onSeen,
  starter,
  answers,
}: {
  ticketId: string;
  number: string | undefined;
  word?: string;
  main?: boolean;
  closeWord?: string;
  /** Leads to the proof, for what cannot be opened. */
  onProof?: (() => void) | undefined;
  /** Hears what was not real. */
  onNotReal?: ((sentences: string[]) => void) | undefined;
  /** Hears that there was something to see. */
  onSeen?: (() => void) | undefined;
  /** Lets another button start it. */
  starter?: RefObject<(() => void) | undefined>;
  /** The dialog can answer the card. Then the button of the card starts it. */
  answers?: Answers | undefined;
}) {
  const { api, connection } = useSession();
  const [shown, setShown] = useState(false);
  const [opened, setOpened] = useState(false);
  const [opening, setOpening] = useState<Opening>();
  /** What the server said instead of starting it. */
  const [refused, setRefused] = useState<string>();
  /** The last question had no answer. */
  const [silent, setSilent] = useState<string>();
  const [wrong, setWrong] = useState<string>();
  /** Which start the answers belong to. Zero while nothing is open. */
  const run = useRef(0);
  const starts = useRef(0);
  const [asked, setAsked] = useState(0);
  /** The app of the ticket and its test keys. Only where keys can be kept. */
  const [keys, setKeys] = useState<{ appId: string; kept: TestKey[] }>();
  const path = `/tickets/${ticketId}/open`;
  const online = connection.state === "online";

  const end = () => {
    if (!run.current) return;
    run.current = 0;
    void api.request(path, { method: "DELETE" }).catch(() => {});
  };
  const ending = useRef(end);
  ending.current = end;
  // Leaving the page ends it too.
  useEffect(() => () => ending.current(), []);

  const take = (next: Opening) => {
    setOpening(next);
    setSilent(undefined);
    const sentences = notReal(next);
    if (sentences.length) onNotReal?.(sentences);
    if (["open", "ran", "tests_only"].includes(next.state)) onSeen?.();
  };

  const start = async () => {
    const mine = ++starts.current;
    run.current = mine;
    setShown(true);
    setOpened(true);
    setOpening(undefined);
    setRefused(undefined);
    setSilent(undefined);
    setWrong(undefined);
    try {
      if (canKeepKeys()) {
        const { appId } = await api.request<Ticket>(`/tickets/${ticketId}`);
        try {
          await lendTestKeys(appId);
          setKeys({ appId, kept: await testKeys(appId) });
        } catch (reason) {
          // Without its keys the app still opens, and says what is not real.
          setKeys({ appId, kept: [] });
          setWrong(typeof reason === "string" ? reason : plain(reason));
        }
        if (run.current !== mine) return;
      }
      const next = await api.request<Opening>(path, { method: "POST" });
      if (run.current === mine) {
        take(next);
        setAsked((n) => n + 1);
      } else if (!run.current) {
        // It was closed before the answer came.
        void api.request(path, { method: "DELETE" }).catch(() => {});
      }
    } catch (reason) {
      if (run.current === mine) setRefused(plain(reason));
    }
  };

  useEffect(() => {
    if (starter) starter.current = () => void start();
  });

  const play = async (sample: string, to: string) => {
    const mine = run.current;
    setWrong(undefined);
    try {
      const next = await api.request<Opening>(`${path}/message`, {
        method: "POST",
        body: { sample, path: to },
      });
      if (run.current === mine) take(next);
    } catch (reason) {
      if (run.current === mine) setWrong(plain(reason));
    }
  };

  const trying = !!opening?.messages || !!opening?.emails;
  const wait =
    opening?.state === "starting"
      ? again.starting
      : opening?.state === "open"
        ? again[trying ? "trying" : "open"]
        : undefined;
  // Each answer counts `asked` up, which starts the next wait.
  useEffect(() => {
    if (!shown || wait === undefined) return;
    const mine = run.current;
    const timer = setTimeout(async () => {
      try {
        const next = await api.request<Opening>(path);
        if (run.current === mine) take(next);
      } catch (reason) {
        if (run.current === mine) setSilent(plain(reason));
      }
      setAsked((n) => n + 1);
    }, wait);
    return () => clearTimeout(timer);
  }, [shown, wait, asked, api, path]);

  const close = () => {
    end();
    setShown(false);
  };

  /** The dialog is gone before the card asks for a reason. */
  const answer = (press: () => void) => {
    close();
    setTimeout(press);
  };
  const ready = !!opening && opening.state !== "starting";

  const address = opening?.state === "open" ? opening.address : undefined;
  const local = address && onThisComputer(address) ? address : undefined;
  const lines = opening?.lines?.length ? opening.lines : undefined;
  const printed = lines && (
    <pre className={styles.lines}>{visible(lines.join("\n"))}</pre>
  );
  const retry = (
    <Button onClick={() => void start()} disabled={!online}>
      Try again
    </Button>
  );

  const state = () => {
    if (refused) {
      return (
        <>
          <p role="alert" className={styles.bad}>
            {visible(refused)}
          </p>
          {retry}
        </>
      );
    }
    if (!opening) return <Loading text="Starting" />;
    switch (opening.state) {
      case "starting":
        return <Loading text={visible(opening.doing ?? "Starting")} />;
      case "open":
        return local ? (
          <>
            <p className={styles.address}>
              {visible(local.replace(/^https?:\/\//, ""))} · with {number} in it
            </p>
            <Button
              variant="main"
              onClick={() => {
                setWrong(undefined);
                openAddress(local).catch((reason) => setWrong(plain(reason)));
              }}
            >
              Open in the browser
            </Button>
            <p className={styles.quiet}>
              Other people on the same network may reach the app while it runs.
            </p>
          </>
        ) : (
          <p role="alert" className={styles.bad}>
            This address is not on this computer, so it is not opened.
          </p>
        );
      case "ran":
        return (
          <>
            <p>It is a command. This is what it printed.</p>
            {printed ?? <p className={styles.quiet}>It printed nothing.</p>}
          </>
        );
      case "tests_only":
        return (
          <>
            <p>
              There is nothing to open here. The tests are the proof that it
              works.
            </p>
            {onProof && (
              <Button
                onClick={() => {
                  close();
                  onProof();
                }}
              >
                Open the proof
              </Button>
            )}
          </>
        );
      case "failed":
        return (
          <>
            <p role="alert" className={styles.bad}>
              It did not start. {visible(opening.reason ?? "")}
            </p>
            {lines && (
              <details>
                <summary>What it printed</summary>
                {printed}
              </details>
            )}
            {retry}
          </>
        );
      default:
        return (
          <>
            <p>It was closed.</p>
            {retry}
          </>
        );
    }
  };

  return (
    <>
      {!answers && (
        <Button
          variant={main && !opened ? "main" : "normal"}
          disabled={!online}
          {...(!online && { title: "Opening needs the connection." })}
          onClick={() => void start()}
        >
          {opened ? `${word} again` : word}
        </Button>
      )}
      <Dialog
        open={shown}
        onOpenChange={(next) => !next && close()}
        title={answers ? "Review it" : word}
        footer={
          answers ? (
            <>
              {ready && (
                <Button onClick={() => answer(answers.yes.onPress)}>
                  {answers.yes.label}
                </Button>
              )}
              {ready && answers.no && (
                <Button
                  onClick={() => answer(answers.no?.onPress ?? (() => {}))}
                >
                  {answers.no.label}
                </Button>
              )}
              <Button variant="quiet" onClick={close}>
                Not now
              </Button>
            </>
          ) : (
            <Button onClick={close}>{closeWord}</Button>
          )
        }
      >
        <div className={styles.body}>
          <div className={styles.body} aria-live="polite">
            {state()}
          </div>
          {!online && <p role="status">No connection</p>}
          {silent && <p role="status">{silent}</p>}
          {wrong && (
            <p role="alert" className={styles.bad}>
              {wrong}
            </p>
          )}
          {opening?.outOfDate && (
            <div role="status">
              <p>The code has changed since this was opened.</p>
              <Button onClick={() => void start()} disabled={!online}>
                Open it again
              </Button>
            </div>
          )}
          {opening && notReal(opening).map((one) => <p key={one}>{one}</p>)}
          {ready && keys && (
            <TestKeys
              {...keys}
              missing={opening.missing}
              onChanged={() => void start()}
            />
          )}
          {opening?.messages && (
            <Messages
              messages={opening.messages}
              disabled={!online}
              onPlay={(sample, to) => void play(sample, to)}
            />
          )}
          {opening?.emails && <Emails emails={opening.emails} />}
        </div>
      </Dialog>
    </>
  );
}
