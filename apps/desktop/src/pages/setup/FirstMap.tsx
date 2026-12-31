// Lets an agent read the code of an app, and shows the first map it draws. The
// price comes before the reading, and nothing is kept before a yes to the map.
import {
  type AgentQuestion,
  type AppShort,
  type CodeMap,
  type CodeReading,
  type MapPart,
  type Message,
  may,
  type PriceRange,
  type ReadSoFar,
} from "@asmodeus/contracts";
import {
  Button,
  Icon,
  PageState,
  PreviewRows,
  Spinner,
  TextArea,
  TextField,
  visible,
} from "@asmodeus/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { usePrefs } from "../../app/prefs.ts";
import { whoCan } from "../../app/words.ts";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { ActButton } from "../../parts/ActButton.tsx";
import { useParts } from "../../parts/context.ts";
import { dollars, range } from "../../parts/decision/money.ts";
import { useFirstWork } from "../../parts/first-work/FirstWork.tsx";
import { useTechnical } from "../../parts/technical.tsx";
import { useRun } from "../home/useRun.ts";
import { modelName, providerName } from "../running/rows.ts";
import styles from "./Setup.module.css";

const none: Message[] = [];
const works = ["waiting", "mapping"];

export function FirstMap() {
  const { me, address, go, back } = useParts();
  const { connection } = useSession();
  const appId = new URLSearchParams(address.split("?", 2)[1] ?? "").get("app");
  const apps = useLoaded<AppShort[]>("/apps", ["app"]);
  const app = apps.data?.find((one) => one.id === appId);
  const leave = () => (back?.onClick ?? (() => go("/", true)))();
  return (
    <div className={styles.page}>
      <div className={styles.way}>
        <Button variant="quiet" className={styles.back} onClick={leave}>
          <Icon name="chevron" className={styles.before ?? ""} />
          Back
        </Button>
      </div>
      <div className={styles.content}>
        {connection.title && (
          <PageState kind="offline" text="You can go on when it is back." />
        )}
        {!may(me, "apps", "on") ? (
          <>
            <h1 className={styles.title}>First map</h1>
            <PageState
              kind="view_only"
              text={`${whoCan(me.access, "apps", "on")} can let agents read the code for a map.`}
            />
          </>
        ) : apps.error ? (
          <PageState
            kind="error"
            text={apps.error}
            action={<Button onClick={apps.reload}>Try again</Button>}
          />
        ) : apps.loading ? (
          <PageState kind="loading" />
        ) : app ? (
          <Reading key={app.id} app={app} />
        ) : (
          <PageState
            kind="error"
            title="This app is not there."
            action={<Button onClick={() => go("/", true)}>Go to Home</Button>}
          />
        )}
      </div>
    </div>
  );
}

function Reading({ app }: { app: AppShort }) {
  const { me, go, ask, done } = useParts();
  const [prefs] = usePrefs(me.person.id);
  const inSetup = !!prefs.setup;
  const on = () => go(inSetup ? "/setup" : "/", true);
  const { outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const first = useFirstWork();
  const found = useLoaded<CodeReading>(`/apps/${app.id}/map`, [
    "app",
    "chat",
    "message",
  ]);
  const offline = connection.wait !== undefined;
  const now = found.data;
  const path = `/apps/${app.id}/map`;

  const read = () =>
    run(async () => {
      if (now?.needed && !(await first.ready(app.id, { show: true }))) return;
      await outbox.command(`${path}/read`, {}, "Reading the code");
      found.reload();
    });

  if (!now) {
    return found.error ? (
      <PageState
        kind="error"
        text={found.error}
        action={<Button onClick={found.reload}>Try again</Button>}
      />
    ) : (
      <PageState kind="loading" />
    );
  }
  if (now.chatId) {
    return (
      <Drawing
        app={app}
        chatId={now.chatId}
        onStop={(stop) =>
          ask({
            title: "Stop reading the code?",
            text: "Nothing is saved yet. You can start again at any time.",
            confirmLabel: "Stop reading",
            run: async () => {
              await stop();
              found.reload();
              done("Stopped. Nothing was saved.");
            },
          })
        }
        onKept={() => {
          found.reload();
          done(`The first map of ${app.name} is saved.`);
        }}
      />
    );
  }
  return (
    <>
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          {now.map ? `The map of ${app.name}` : `Read the code of ${app.name}`}
        </h1>
        <p className={styles.text}>
          {now.map
            ? "Every agent reads it to find its way."
            : "An agent reads the code once and draws a map: the parts, the screens and what the software is about. Every agent reads the map later to find its way. Nothing in the code changes."}
        </p>
      </div>
      {now.map && (
        <>
          <Answered answers={now.map.answers} />
          <Named label="Areas" all={now.map.areas} />
          <Named label="Parts" all={now.map.parts} />
        </>
      )}
      {now.waits ? (
        <PageState kind="view_only" title={now.waits} />
      ) : (
        <Cost now={now} />
      )}
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
      <div className={styles.buttons}>
        {now.map ? (
          <>
            <Button variant="main" onClick={on}>
              {inSetup ? "Go on with setup" : "Go to Home"}
            </Button>
            {!now.waits && (
              <ActButton busy={busy} disabled={offline} onClick={read}>
                Read the code again
              </ActButton>
            )}
          </>
        ) : (
          <>
            {now.waits?.includes("Setup") ? (
              <Button variant="main" onClick={() => go("/setup")}>
                Open Setup
              </Button>
            ) : (
              !now.waits && (
                <ActButton
                  variant="main"
                  busy={busy}
                  disabled={offline}
                  onClick={read}
                >
                  Read this code
                </ActButton>
              )
            )}
            <Button variant="quiet" onClick={on}>
              Not now
            </Button>
          </>
        )}
      </div>
      {first.dialog}
    </>
  );
}

/** Reading often costs cents, and "up to $1" would say too much. */
const probably = ({ low, high }: PriceRange) =>
  high < 1 ? `up to ${dollars(Math.ceil(high * 100) / 100)}` : range(low, high);

/** Said before anything is read. */
function Cost({ now }: { now: CodeReading }) {
  const [technical] = useTechnical();
  const { work, readPrice } = now;
  if (!work) return null;
  const price = !work.priceKnown
    ? ". The price is not known."
    : readPrice
      ? ` and costs ${probably(readPrice)}.`
      : ".";
  return (
    <div className={styles.words}>
      <p className={styles.text}>It usually takes 1 to 10 minutes{price}</p>
      <p className={styles.hint}>
        {providerName(work.provider)} · {modelName(work.model, technical)} reads
        it. The code goes to the company behind this tool.
      </p>
    </div>
  );
}

const count = (n: number, one: string, more = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : more}`;

/** What is found one after the other, with counts. */
function stepsOf(so: ReadSoFar = {}) {
  const { repositories, files, parts, agreements = 0, screens, areas } = so;
  return [
    {
      title: "Reading the repositories",
      found:
        repositories !== undefined &&
        `${count(repositories, "repository", "repositories")} · ${count(files ?? 0, "file")}`,
    },
    {
      title: "Finding the programs and services",
      found: parts !== undefined && count(parts, "part"),
    },
    {
      title: "Finding agreements between repositories",
      found: parts !== undefined && count(agreements, "agreement"),
    },
    {
      title: "Finding the screens",
      found: screens !== undefined && count(screens, "screen"),
    },
    {
      title: "Drawing the first map",
      found: areas !== undefined && count(areas, "area"),
    },
  ];
}

function Drawing({
  app,
  chatId,
  onStop,
  onKept,
}: {
  app: AppShort;
  chatId: string;
  onStop: (stop: () => Promise<void>) => void;
  onKept: () => void;
}) {
  const { me } = useParts();
  const { api, outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const path = `/chats/${chatId}/messages`;
  const loaded = useLoaded<Message[]>(path, ["chat", "message"]);
  const messages = loaded.data ?? none;
  const answers = useDraft<string[]>(me.person.id, `map/${chatId}`, []);
  const [wish, setWish] = useState<string>();
  const title = useRef<HTMLHeadingElement>(null);
  const offline = connection.wait !== undefined;

  const first = messages[0];
  const last = messages.findLast((one) => one.personId);
  const drawn = messages.findLast((one) => one.map);
  const questions =
    messages.find((one) => one.questions)?.questions ?? ([] as AgentQuestion[]);
  const at = !!last?.step && works.includes(last.step);
  const failed = last?.step === "failed" ? last.noAnswerBecause : undefined;
  const open = answers.value.length < questions.length;

  // The map is what the person waited for.
  const seen = useRef(!!drawn || !loaded.data);
  const there = !!drawn;
  useEffect(() => {
    if (there && !seen.current) title.current?.focus();
    if (loaded.data) seen.current = there;
  }, [there, loaded.data]);

  if (!last || !first) {
    return loaded.error ? (
      <PageState
        kind="error"
        text={loaded.error}
        action={<Button onClick={loaded.reload}>Try again</Button>}
      />
    ) : (
      <PageState kind="loading" />
    );
  }

  const send = (to: string, body: Record<string, unknown>, what: string) =>
    run(async () => {
      await outbox.command(to, body, what);
      setWish(undefined);
      loaded.reload();
    });
  const again = () =>
    run(async () => {
      await api.request(`/messages/${last.id}/again`, { method: "POST" });
      loaded.reload();
    });
  const stop = async () => {
    await api.request(`/messages/${last.id}/stop`, { method: "POST" });
  };
  const keep = () =>
    run(async () => {
      await api.request(`/apps/${app.id}/map`, {
        method: "POST",
        body: {
          messageId: drawn?.id,
          answers: questions.flatMap(({ text }, i) =>
            answers.value[i]
              ? [{ question: text, answer: answers.value[i] }]
              : [],
          ),
        },
      });
      answers.clear();
      onKept();
    });
  const change = (event: FormEvent) => {
    event.preventDefault();
    if (wish?.trim()) send(path, { text: wish.trim() }, "Your wish");
  };

  return (
    <>
      <h1 ref={title} className={styles.title} tabIndex={-1}>
        {drawn ? `The first map of ${app.name}` : `Reading ${app.name}`}
      </h1>
      <section className={styles.group} aria-label="What was read">
        <ul className={styles.steps}>
          {stepsOf(first.readSoFar).map(({ title, found }, i, all) => {
            const now =
              !found && at && first === last && (i === 0 || all[i - 1]?.found);
            return (
              <li key={title} data-later={(!found && !now) || undefined}>
                <span className={styles.mark}>
                  {found ? (
                    <Icon name="approve" label="Done" />
                  ) : (
                    now && <Spinner />
                  )}
                </span>
                <span>{title}</span>
                <span className={styles.found}>{found}</span>
              </li>
            );
          })}
        </ul>
        {!drawn && at && (
          <div className={styles.buttons}>
            <Button disabled={offline} onClick={() => onStop(stop)}>
              Cancel
            </Button>
          </div>
        )}
      </section>
      {failed && (
        <PageState
          kind="error"
          title={failed}
          action={
            <Button disabled={offline || busy} onClick={again}>
              Try again
            </Button>
          }
        />
      )}
      {drawn?.map && (
        <>
          <p className={styles.text}>{visible(drawn.text)}</p>
          {questions.map(
            (one, i) =>
              i <= answers.value.length && (
                <Ask
                  key={one.text}
                  question={one}
                  answer={answers.value[i]}
                  onAnswer={(answer) =>
                    answers.change(answers.value.toSpliced(i, 1, answer))
                  }
                />
              ),
          )}
          {!open && (
            <>
              <Named label="Areas" all={drawn.map.areas} />
              <Named label="Parts" all={drawn.map.parts} />
              <Screens map={drawn.map} />
              {at ? (
                <div role="status" className={styles.buttons}>
                  <Spinner />
                  <span>The agent changes the map</span>
                  <Button
                    variant="quiet"
                    disabled={offline}
                    onClick={() =>
                      run(async () => {
                        await stop();
                        loaded.reload();
                      })
                    }
                  >
                    Stop
                  </Button>
                </div>
              ) : wish !== undefined ? (
                <form className={styles.group} onSubmit={change}>
                  <TextArea
                    label="What is wrong or missing?"
                    autoFocus
                    value={wish}
                    onChange={(event) => setWish(event.target.value)}
                  />
                  <div className={styles.buttons}>
                    <Button
                      type="submit"
                      variant="main"
                      disabled={!wish.trim() || busy || offline}
                    >
                      Send
                    </Button>
                    <Button variant="quiet" onClick={() => setWish(undefined)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <div className={styles.buttons}>
                  <ActButton
                    variant="main"
                    busy={busy}
                    disabled={offline}
                    onClick={keep}
                  >
                    Save this map
                  </ActButton>
                  <Button disabled={offline} onClick={() => setWish("")}>
                    Change something
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
    </>
  );
}

function Ask({
  question,
  answer,
  onAnswer,
}: {
  question: AgentQuestion;
  answer: string | undefined;
  onAnswer: (answer: string) => void;
}) {
  const [own, setOwn] = useState("");
  const text = visible(question.text);
  return (
    <fieldset className={styles.ask}>
      <legend>{text}</legend>
      <div className={styles.buttons}>
        {question.answers.map((one) => (
          <Button
            key={one}
            aria-pressed={answer === one}
            onClick={() => onAnswer(one)}
          >
            {visible(one)}
          </Button>
        ))}
        <Button
          variant="quiet"
          aria-pressed={answer === ""}
          onClick={() => onAnswer("")}
        >
          Skip
        </Button>
      </div>
      {answer && !question.answers.includes(answer) && (
        <p className={styles.text}>{visible(answer)}</p>
      )}
      <form
        className={styles.own}
        onSubmit={(event) => {
          event.preventDefault();
          if (!own.trim()) return;
          onAnswer(own.trim());
          setOwn("");
        }}
      >
        <TextField
          label={`Another answer: ${text}`}
          hideLabel
          placeholder="Another answer"
          value={own}
          onChange={(event) => setOwn(event.target.value)}
        />
        <Button type="submit" disabled={!own.trim()}>
          Answer
        </Button>
      </form>
    </fieldset>
  );
}

function Named({ label, all }: { label: string; all: MapPart[] }) {
  return (
    <PreviewRows
      label={`${label} · ${all.length}`}
      emptyText="None found"
      rows={all.map((one, i) => ({
        id: String(i),
        label: one.name,
        line: one.about,
      }))}
    />
  );
}

function Screens({ map: { screens } }: { map: CodeMap }) {
  const nameOf = (id: string) => screens.find((one) => one.id === id)?.name;
  return (
    <PreviewRows
      label={`Screens · ${screens.length}`}
      emptyText="None found"
      rows={screens.map(({ id, name, under }) => ({
        id,
        label: name,
        ...(under && { line: `Under ${nameOf(under) ?? under}` }),
      }))}
    />
  );
}

function Answered({
  answers,
}: {
  answers: { question: string; answer: string }[];
}) {
  if (!answers.length) return null;
  return (
    <PreviewRows
      label="What you answered"
      rows={answers.map(({ question, answer }, i) => ({
        id: String(i),
        label: question,
        line: answer,
      }))}
    />
  );
}
