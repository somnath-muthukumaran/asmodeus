// Starts something that does not exist yet: a sentence, at most two questions,
// a suggestion with its price, and the yes. Nothing is made before that.
import {
  type AppShort,
  type BeginProduct,
  type Chat,
  type Connection,
  type FirstWork,
  type Message,
  may,
  type ProductSuggestion,
} from "@asmodeus/contracts";
import {
  Button,
  Choice,
  CodeBlock,
  Icon,
  PageState,
  Spinner,
  TextArea,
  TextField,
  visible,
} from "@asmodeus/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ApiError } from "../../app/api.ts";
import { whoCan } from "../../app/words.ts";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { ActButton } from "../../parts/ActButton.tsx";
import { useParts } from "../../parts/context.ts";
import { dollars } from "../../parts/decision/money.ts";
import {
  Models,
  named,
  type Picked,
  readerOf,
} from "../../parts/first-work/FirstWork.tsx";
import { Talk } from "../../parts/message-box/Talk.tsx";
import { useStrategies } from "../../parts/strategies.ts";
import { useTechnical } from "../../parts/technical.tsx";
import { canChooseFolder, chooseFolder } from "../../shell/index.ts";
import { useRun } from "../home/useRun.ts";
import { firstQuestion, keyFrom, keyPattern } from "../new-app/words.ts";
import { modelName, providerName } from "../running/rows.ts";
import styles from "./Setup.module.css";
import { useAfterApp, useStep } from "./steps.ts";

/** What was typed and chosen. It is kept until the product is there. */
type Form = {
  chat: string;
  text: string;
  reply: string;
  /** Null while they come from the suggestion. */
  name: string | null;
  key: string | null;
  place: string | null;
  strategy: string;
  picked: Picked;
  /** What the runner makes after the yes. */
  connection: string;
};

const empty: Form = {
  chat: "",
  text: "",
  reply: "",
  name: null,
  key: null,
  place: null,
  strategy: "prototype",
  picked: {},
  connection: "",
};

const examples = [
  "A refund tracker for our support team",
  "A storefront where small shops sell digital goods",
];

/** How often to look while the folder is made, in milliseconds. */
const every = 1000;

const none: Message[] = [];

export function NewProduct() {
  const { me, go, back } = useParts();
  const { connection } = useSession();
  const draft = useDraft(me.person.id, "new-product", empty);
  const form = { ...empty, ...draft.value };
  const latest = useRef(form);
  latest.current = form;
  const change = (part: Partial<Form>) => {
    latest.current = { ...latest.current, ...part };
    draft.change(latest.current);
  };
  const [made, setMade] = useState<{ appId: string; one: ProductSuggestion }>();
  const leave = () => (back?.onClick ?? (() => go("/", true)))();
  const mayBegin = may(me, "apps", "on") && may(me, "start", "on");

  return (
    <div className={styles.page}>
      <div className={styles.way}>
        <Button className={styles.back} onClick={leave}>
          <Icon name="chevron" className={styles.before ?? ""} />
          Back
        </Button>
      </div>
      <div className={styles.content}>
        {connection.title && (
          <PageState kind="offline" text="You can go on when it is back." />
        )}
        {!mayBegin ? (
          <>
            <h1 className={styles.title}>Something new</h1>
            <PageState
              kind="view_only"
              text={`${whoCan(me.access, may(me, "apps", "on") ? "start" : "apps", "on")} can start a new product.`}
            />
          </>
        ) : made ? (
          <Made {...made} />
        ) : form.chat ? (
          <Shaping
            form={form}
            change={change}
            onAgain={() => draft.clear()}
            onMade={(appId, one) => {
              setMade({ appId, one });
              draft.clear();
            }}
          />
        ) : (
          <Describe form={form} change={change} />
        )}
      </div>
    </div>
  );
}

type Props = { form: Form; change: (part: Partial<Form>) => void };

/** What would work now, asked again when a tool was checked. */
const useWork = (strategy: string, picked: Picked = {}) => {
  const query = new URLSearchParams({ strategy });
  for (const [size, one] of Object.entries(picked)) {
    query.set(size, `${one.provider}/${one.model}`);
  }
  return useLoaded<FirstWork>(`/new-product/work?${query}`, ["person"]);
};

function Describe({ form, change }: Props) {
  const { outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const [technical] = useTechnical();
  const work = useWork(form.strategy);
  const text = form.text.trim();
  const thinks = work.data?.work.find((one) => one.size === "standard");
  const send = () => {
    if (!text) return;
    run(async () => {
      const chat = await outbox.command<Chat>(
        "/chats",
        { newProduct: true, text },
        "What you want to build",
      );
      change({ chat: chat.id, text: "" });
    });
  };
  return (
    <form
      className={styles.group}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          What are we building?
        </h1>
        <p className={styles.text}>
          A sentence or two is enough. You answer at most two questions, and
          nothing is made before you say yes to the plan.
        </p>
      </div>
      <TextArea
        label="What you want to build"
        hideLabel
        placeholder="Describe what you want to build"
        rows={4}
        value={form.text}
        onChange={(event) => change({ text: event.target.value })}
      />
      {!text && (
        <div className={styles.buttons}>
          {examples.map((one) => (
            <Button key={one} onClick={() => change({ text: one })}>
              {one}
            </Button>
          ))}
        </div>
      )}
      {work.data?.waits && <NoTool why={work.data.waits} again={work.reload} />}
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
      <div className={styles.buttons}>
        <ActButton
          type="submit"
          variant="main"
          busy={busy}
          disabled={
            !text || connection.wait !== undefined || !!work.data?.waits
          }
        >
          Continue
        </ActButton>
      </div>
      {thinks && (
        <p className={styles.hint}>
          {providerName(thinks.provider)} · {modelName(thinks.model, technical)}{" "}
          reads what you write and suggests how to build it.
        </p>
      )}
    </form>
  );
}

function NoTool({ why, again }: { why: string; again: () => void }) {
  const { me, go } = useParts();
  const [, openStep] = useStep(me);
  return (
    <PageState
      kind="view_only"
      title={why}
      action={
        <>
          <Button
            onClick={() => {
              openStep(1);
              go("/setup");
            }}
          >
            Open Setup
          </Button>
          <Button variant="quiet" onClick={again}>
            Check again
          </Button>
        </>
      }
    />
  );
}

function Shaping({
  form,
  change,
  onAgain,
  onMade,
}: Props & {
  onAgain: () => void;
  onMade: (appId: string, one: ProductSuggestion) => void;
}) {
  const { api, outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const path = `/chats/${form.chat}/messages`;
  const loaded = useLoaded<Message[]>(path, ["chat", "message"]);
  const messages = loaded.data ?? none;
  const [asks, setAsks] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const offline = connection.wait !== undefined;
  const last = messages.at(-1);
  const mine = messages.findLast((one) => one.personId);
  const thinking =
    !!mine?.step && !["done", "failed", "stopped"].includes(mine.step);
  const one = thinking ? undefined : last?.suggestion;

  // The suggestion is what the person waited for.
  const shown = useRef<string>(undefined);
  useEffect(() => {
    if (!last) return;
    if (shown.current && shown.current !== last.id && last.suggestion) {
      title.current?.focus();
    }
    shown.current = last.id;
  }, [last]);

  if (!last) {
    return loaded.error ? (
      <PageState
        kind="error"
        text={loaded.error}
        action={
          <>
            <Button onClick={loaded.reload}>Try again</Button>
            <Button variant="quiet" onClick={onAgain}>
              Start again
            </Button>
          </>
        }
      />
    ) : (
      <PageState kind="loading" />
    );
  }

  const say = (text: string) =>
    run(async () => {
      await outbox.command(path, { text }, "Your message");
      // Another suggestion may have another name.
      change({ reply: "", name: null, key: null, place: null });
      setAsks(false);
      loaded.reload();
    });
  const tell = (what: "again" | "stop") =>
    run(async () => {
      await api.request(`/messages/${mine?.id}/${what}`, { method: "POST" });
      loaded.reload();
    });

  return (
    <>
      <div className={styles.words}>
        <h1 ref={title} className={styles.title} tabIndex={-1}>
          {one ? "How I would build it" : "What are we building?"}
        </h1>
        {!form.connection && (
          <div>
            <Button variant="quiet" disabled={thinking} onClick={onAgain}>
              Start again
            </Button>
          </div>
        )}
      </div>
      <Talk messages={messages} />
      {thinking && (
        <div role="status" className={styles.buttons}>
          <Spinner />
          <span>Thinking about how to build it</span>
          <Button
            variant="quiet"
            disabled={offline}
            onClick={() => tell("stop")}
          >
            Stop
          </Button>
        </div>
      )}
      {(mine?.step === "failed" || mine?.step === "stopped") && (
        <PageState
          kind={mine.step === "failed" ? "error" : "view_only"}
          title={mine.noAnswerBecause ?? "Stopped."}
          action={
            <Button disabled={busy || offline} onClick={() => tell("again")}>
              Try again
            </Button>
          }
        />
      )}
      {one && (
        <Suggested
          one={one}
          offline={offline}
          onLook={() => say("I installed what was missing. Look again.")}
        />
      )}
      {one && !form.connection && !asks && (
        <div>
          <Button onClick={() => setAsks(true)}>
            Choose another technology, or change something
          </Button>
        </div>
      )}
      {!thinking && !form.connection && (asks || !one) && (
        <form
          className={styles.group}
          onSubmit={(event) => {
            event.preventDefault();
            if (form.reply.trim()) say(form.reply.trim());
          }}
        >
          <TextArea
            label={one ? "What should be different?" : "Your answer"}
            placeholder={
              one ? "For example: build it with Python and Django" : ""
            }
            autoFocus
            value={form.reply}
            onChange={(event) => change({ reply: event.target.value })}
          />
          <div className={styles.buttons}>
            <ActButton
              type="submit"
              variant={one ? "normal" : "main"}
              busy={busy}
              disabled={!form.reply.trim() || offline}
            >
              Send
            </ActButton>
            {one && (
              <Button variant="quiet" onClick={() => setAsks(false)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
      {one && !one.cannot && !asks && (
        <Agree
          key={last.id}
          form={form}
          change={change}
          messageId={last.id}
          one={one}
          onMade={(appId) => onMade(appId, one)}
          onOld={loaded.reload}
        />
      )}
    </>
  );
}

function Suggested({
  one,
  offline,
  onLook,
}: {
  one: ProductSuggestion;
  offline: boolean;
  onLook: () => void;
}) {
  const { done } = useParts();
  const [copied, setCopied] = useState<string>();
  const copy = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(command);
    } catch {
      done("Could not copy. Select the text and copy it by hand.");
    }
  };
  return (
    <section className={styles.card} aria-label="The suggestion">
      <Row label="What I understood">{visible(one.understood)}</Row>
      <Row label="Built with">
        <strong>{visible(one.technology)}</strong>
        <span>{visible(one.why)}</span>
      </Row>
      <Row label="First">
        {one.starter
          ? "A tested starter with a page, a sign-in and tests is copied. No agent works on it."
          : "Agents build the base as the first ticket: it starts, and its tests pass. Features come after it."}
      </Row>
      {(one.missing.length > 0 || one.cannot) && (
        <Row label="This computer">
          {one.cannot && <p role="alert">{visible(one.cannot)}</p>}
          {one.missing.map(({ name, command }) => (
            <div key={name} className={styles.words}>
              <span>{visible(name)} is not installed.</span>
              {command && (
                <CodeBlock
                  code={command}
                  label={`Install ${name}`}
                  copied={copied === command}
                  onCopy={() => void copy(command)}
                />
              )}
            </div>
          ))}
          {one.missing.length > 0 && (
            <Button disabled={offline} onClick={onLook}>
              I installed it, look again
            </Button>
          )}
        </Row>
      )}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.hint}>{label}</span>
      <div>{children}</div>
    </div>
  );
}

function Agree({
  form,
  change,
  messageId,
  one,
  onMade,
  onOld,
}: Props & {
  messageId: string;
  one: ProductSuggestion;
  onMade: (appId: string) => void;
  onOld: () => void;
}) {
  const { rows } = useStrategies();
  const { me } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const apps = useLoaded<AppShort[]>("/apps", ["app"]);
  const loaded = useWork(form.strategy, form.picked);
  // Another choice has another price. What was there stays until it is known.
  const before = useRef<FirstWork>(undefined);
  if (loaded.data) before.current = loaded.data;
  const work = loaded.data ?? before.current;
  const [failed, setFailed] = useState<string>();
  const offline = connection.wait !== undefined;

  const name = form.name ?? one.name;
  const key = form.key ?? keyFrom(name);
  const place = form.place ?? `~/${folderOf(name)}`;
  const taken = apps.data ?? [];
  const nameTaken = taken.some(
    (app) => app.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const keyTaken = taken.some((app) => app.key === key);
  const picked = { ...(work && named(work)), ...form.picked };
  const { small, standard, strong } = picked;

  const making = !!form.connection;
  const look = useRef(() => {});
  look.current = async () => {
    try {
      const now = await api.request<Connection>(
        `/connections/${form.connection}`,
      );
      if (now.appId) onMade(now.appId);
      else if (now.state === "failed") {
        setFailed(now.reason ?? "It could not be made.");
        change({ connection: "" });
      }
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "not_found") {
        setFailed(
          "Asmodeus was started anew meanwhile. Look on Home whether the app is there, before you say yes once more.",
        );
        change({ connection: "" });
      }
    }
  };
  useEffect(() => {
    if (!making || offline) return;
    look.current();
    const timer = setInterval(() => look.current(), every);
    return () => clearInterval(timer);
  }, [making, offline]);

  if (making) {
    return (
      <p role="status" className={styles.buttons}>
        <Spinner />
        Making the folder {place}
      </p>
    );
  }
  if (!work) {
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
  if (work.waits) return <NoTool why={work.waits} again={loaded.reload} />;

  const nameOk = name.trim().length >= 3 && !nameTaken;
  const keyOk = keyPattern.test(key) && !keyTaken;
  const reader = readerOf(work.tools, picked);
  const ok =
    nameOk && keyOk && !!place.trim() && !!small && !!standard && !!strong;
  const yes = () => {
    if (!small || !standard || !strong) return;
    setFailed(undefined);
    run(async () => {
      try {
        const now = await api.request<Connection>("/new-product", {
          method: "POST",
          body: {
            messageId,
            name: name.trim(),
            key,
            strategy: form.strategy,
            place: place.trim(),
            models: { small, standard, strong },
            ...(reader && {
              reader: { provider: reader.provider, model: reader.model },
            }),
          } satisfies BeginProduct,
        });
        change({ name, key, place, connection: now.id });
      } catch (reason) {
        // Something else would work now, or there is a newer suggestion.
        if (reason instanceof ApiError && reason.code === "out_of_date") {
          change({ picked: {} });
          loaded.reload();
          onOld();
        }
        throw reason;
      }
    });
  };

  return (
    <form
      className={styles.group}
      style={{ gap: "1.25rem" }}
      onSubmit={(event) => {
        event.preventDefault();
        if (ok && !offline) yes();
      }}
    >
      <TextField
        label="Name"
        maxLength={80}
        value={name}
        onChange={(event) => change({ name: event.target.value })}
        {...(nameTaken
          ? { error: "There is already an app with this name." }
          : !nameOk && { error: "Three letters or more." })}
      />
      <TextField
        label="Key"
        value={key}
        onChange={(event) =>
          change({
            key: event.target.value
              .toUpperCase()
              .replace(/[^A-Z]/g, "")
              .slice(0, 4),
          })
        }
        {...(keyTaken
          ? { error: `${key} is already used by another app.` }
          : !keyOk
            ? { error: "Two to four capital letters." }
            : { hint: `Tickets will be ${key}-1, ${key}-2 and so on.` })}
      />
      <div className={styles.group}>
        <TextField
          label="Folder"
          value={place}
          hint="A new or empty folder on this computer."
          onChange={(event) => change({ place: event.target.value })}
        />
        {canChooseFolder() && (
          <div>
            <Button
              onClick={async () => {
                const folder = await chooseFolder();
                if (folder) change({ place: `${folder}/${folderOf(name)}` });
              }}
            >
              Choose where
            </Button>
          </div>
        )}
      </div>
      <Choice
        label="How careful agents are"
        options={firstQuestion(rows)}
        value={form.strategy}
        onValueChange={(strategy) => change({ strategy })}
      />
      <section className={styles.group} aria-label="What will work">
        <Models
          tools={work.tools}
          picked={picked}
          onPick={(next) => change({ picked: next })}
        />
      </section>
      {may(me, "costs", "view") && (
        <p className={styles.text} role="status">
          {loaded.data ? priceOf(loaded.data, one) : "Working out the price."}
        </p>
      )}
      {(failed ?? refused) && (
        <p role="alert" className={styles.error}>
          {failed ?? refused}
        </p>
      )}
      <div className={styles.buttons}>
        <ActButton
          type="submit"
          variant="main"
          busy={busy}
          disabled={!ok || offline || !loaded.data}
        >
          Yes, begin
        </ActButton>
      </div>
      <p className={styles.hint}>
        {one.starter ? "The" : "The base and the"} first idea{" "}
        {one.starter ? "begins" : "begin"} at once. What agents read goes to the
        companies behind these tools.
      </p>
    </form>
  );
}

/** A folder name of a product: "Pots & Pans" becomes pots-pans. */
export const folderOf = (name: string) =>
  name
    .normalize("NFD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "new-app";

function priceOf(work: FirstWork, { starter }: ProductSuggestion) {
  if (work.priceNotKnown) {
    return "The price is not known for every model you chose.";
  }
  const words = ({ low, high }: { low: number; high: number }) =>
    `${dollars(low)} to ${dollars(high)}`;
  const { basePrice, quickFix } = work;
  return [
    starter
      ? "The starter costs nothing."
      : basePrice && `The base will probably cost ${words(basePrice)}.`,
    quickFix && `A small change later costs about ${words(quickFix)}.`,
    "You see the price of the first idea before it is built.",
  ]
    .filter(Boolean)
    .join(" ");
}

function Made({ appId, one }: { appId: string; one: ProductSuggestion }) {
  const { after, label } = useAfterApp();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <>
      <div className={styles.words}>
        <h1 ref={title} className={styles.title} tabIndex={-1}>
          It has begun
        </h1>
        <p className={styles.text}>
          {one.starter
            ? "The starter is in its folder. Agents think about the first idea and ask you on Home."
            : "Agents build the base first and think about the first idea. They ask you on Home."}
        </p>
      </div>
      <div className={styles.buttons}>
        <Button variant="main" onClick={() => after(appId)}>
          {label}
        </Button>
      </div>
    </>
  );
}
