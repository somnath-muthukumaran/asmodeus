// Writing an idea well. It is a private draft, and nothing runs, until the
// person sends it.
import {
  type CostEstimate,
  type Horizon,
  type Idea,
  may,
} from "@asmodeus/contracts";
import {
  Button,
  Choice,
  Files,
  LinkButton,
  SidePanel,
  Status,
  TextArea,
  TextField,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { type ItemFiles, useFiles } from "../../../files/useFiles.ts";
import { useKept } from "../../../files/useKept.ts";
import { useDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { range } from "../../../parts/decision/money.ts";
import { useFirstWork } from "../../../parts/first-work/FirstWork.tsx";
import { decider } from "../../home/wishWords.ts";
import { horizons } from "../words.ts";
import { alike } from "./alike.ts";
import styles from "./NewIdea.module.css";

type Written = {
  title: string;
  problem: string;
  whoFor: string;
  horizon: Horizon;
  goal: string;
  /** Only while all apps are open. */
  appId?: string;
  /** Files that wait for an idea that is not saved yet. */
  files?: string[];
};

type HomeDraft = { text: string; way: object; files?: string[] };
const noHome: HomeDraft = { text: "", way: {} };
const later = "This is sent as soon as the connection is back.";

const writtenIn = (idea: Idea | undefined): Written => ({
  title: idea?.title ?? "",
  problem: idea?.problem ?? "",
  whoFor: idea?.whoFor ?? "",
  horizon: idea?.horizon ?? "later",
  goal: idea?.goal ?? "",
});

export type NewIdeaProps = {
  /** A draft that was saved before. Left out for a new one. */
  saved?: Idea | undefined;
  /** All that the person sees, to find one like it. */
  ideas: Idea[];
  onOpen: (idea: Idea) => void;
  /** Something was saved, sent or deleted. */
  onChanged: () => void;
  onClose: () => void;
};

export function NewIdea(props: NewIdeaProps) {
  return props.saved ? (
    <Saved {...props} saved={props.saved} />
  ) : (
    <Fresh {...props} />
  );
}

/** Its files belong to the idea already. */
function Saved(props: NewIdeaProps & { saved: Idea }) {
  const { me } = useParts();
  const { api } = useSession();
  const draft = useDraft(
    me.person.id,
    `idea/${props.saved.id}`,
    writtenIn(props.saved),
  );
  const files = useFiles(api, "idea", props.saved.id);
  return <Form {...props} draft={draft} files={files} />;
}

/** Its files are kept for the person until the idea is there. */
function Fresh(props: NewIdeaProps) {
  const { me } = useParts();
  const draft = useDraft(me.person.id, "idea/new", writtenIn(undefined));
  // An upload may end after more was written.
  const latest = useRef(draft.value);
  latest.current = draft.value;
  const kept = useKept(draft.value.files ?? [], (id) => {
    latest.current = {
      ...latest.current,
      files: [...(latest.current.files ?? []), id],
    };
    draft.change(latest.current);
  });
  return <Form {...props} draft={draft} files={kept} ids={kept.ids} />;
}

/** What the first step usually costs. Says nothing until it is known. */
function Price({ appId }: { appId: string }) {
  const { data } = useLoaded<CostEstimate>(
    `/costs/estimate?firstStepIn=${appId}`,
    [],
  );
  const { range: about, noPrice = [] } = data ?? {};
  return (
    <>
      {about && about.high > 0 && ` Usually ${range(about.low, about.high)}.`}
      {noPrice.length > 0 &&
        ` ${noPrice.join(", ")} ${noPrice.length === 1 ? "has" : "have"} no known price.`}
    </>
  );
}

function Form({
  saved,
  ideas,
  draft,
  files,
  ids = [],
  onOpen,
  onChanged,
  onClose,
}: NewIdeaProps & {
  draft: ReturnType<typeof useDraft<Written>>;
  files: ItemFiles;
  /** The kept files that a new idea takes. */
  ids?: string[];
}) {
  const { me, go, done, ask } = useParts();
  const { api, outbox, connection } = useSession();
  const { apps, app, appOf } = useApps();
  const home = useDraft(me.person.id, "home", noHome);
  const first = useFirstWork();
  const now = draft.value;
  const [missing, setMissing] = useState<"save" | "send">();
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState<"save" | "send" | "delete">();
  const [keptNote, setKeptNote] = useState(draft.found);
  const running = useRef(false);
  const here = useRef(true);
  const titleField = useRef<HTMLInputElement>(null);
  const problemField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    here.current = true;
    titleField.current?.focus();
    return () => {
      here.current = false;
    };
  }, []);

  const starts = may(me, "start", "on");
  const appId = saved?.appId ?? app?.id ?? now.appId ?? apps[0]?.id ?? "";
  const its = appOf(appId);
  const who = decider("idea", its);
  const offline = connection.wait !== undefined;

  const change = (part: Partial<Written>) => {
    setRefused(undefined);
    draft.change({ ...now, ...part });
  };
  const title = now.title.trim();
  const problem = now.problem.trim();
  const written = [
    title,
    problem,
    now.whoFor.trim() && `For: ${now.whoFor.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const empty = !written && !now.goal.trim() && ids.length === 0;

  const like = alike(
    title,
    ideas.filter((one) => one.id !== saved?.id && one.appId === appId),
  );
  const goals = [
    ...new Set(
      ideas
        .filter((one) => one.appId === appId)
        .flatMap((one) => one.goal?.trim() || []),
    ),
  ]
    .sort()
    .slice(0, 6);

  /** One at a time. After it, the form is gone or says what went wrong. */
  const once = async (
    what: "save" | "send" | "delete",
    does: () => Promise<void>,
  ) => {
    if (running.current) return;
    running.current = true;
    setBusy(what);
    setRefused(undefined);
    try {
      await does();
      onChanged();
      if (here.current) onClose();
    } catch (error) {
      // Closed meanwhile: then only a message can say it.
      if (here.current) setRefused(plain(error));
      else done(`“${title}” was not sent. ${plain(error)}`);
    }
    running.current = false;
    setBusy(undefined);
  };

  const store = async (begin: boolean) => {
    const fields = {
      title,
      problem,
      whoFor: now.whoFor.trim(),
      horizon: now.horizon,
      goal: now.goal.trim(),
    };
    const what = `The idea “${title}”`;
    if (!saved)
      return outbox.command<Idea>(
        "/ideas",
        {
          appId,
          ...fields,
          path: "idea",
          ...(ids.length && { attachmentIds: ids }),
          begin,
        },
        what,
      );
    const idea = await outbox.change<Idea>(
      `/ideas/${saved.id}`,
      { revision: saved.revision, ...fields },
      what,
    );
    if (begin)
      await outbox.command("/commands/send-idea", { ideaId: saved.id }, what);
    return idea;
  };

  const save = () => {
    if (!title) {
      setMissing("save");
      titleField.current?.focus();
      return;
    }
    void once("save", async () => {
      const idea = await store(false);
      draft.clear();
      done(`${idea.number} is saved as a draft. Only you can see it.`);
    });
  };

  const send = async () => {
    if (!title || !problem) {
      setMissing("send");
      (title ? problemField : titleField).current?.focus();
      return;
    }
    if (running.current || files.busy) return;
    // The first real work of an app asks first which model it may use.
    if (starts && !(await first.ready(appId))) return;
    void once("send", async () => {
      const idea = await store(true);
      draft.clear();
      done(
        starts
          ? `${idea.number} is in Discovery. The agent starts reading.`
          : `${idea.number} is sent to ${who}. You get an update in Inbox.`,
      );
    });
  };

  const discard = () => {
    if (saved) {
      ask({
        title: "Delete this draft?",
        text: "What you wrote and its files are deleted. This cannot be undone.",
        confirmLabel: "Delete draft",
        danger: true,
        run: async () => {
          await api.request(`/ideas/${saved.id}`, { method: "DELETE" });
          draft.clear();
          onChanged();
          done("Draft deleted.");
          onClose();
        },
      });
      return;
    }
    const drop = () => {
      for (const id of ids) files.onRemove(id);
      draft.clear();
      onClose();
    };
    if (empty) drop();
    else
      ask({
        title: "Discard this idea?",
        text: "What you wrote and its files are deleted. This cannot be undone.",
        confirmLabel: "Discard",
        danger: true,
        run: drop,
      });
  };

  const startAgain = () => {
    for (const id of ids) files.onRemove(id);
    setKeptNote(false);
    draft.clear();
    titleField.current?.focus();
  };

  const talk = () => {
    if (written || ids.length) {
      const { text, files: had = [] } = home.value;
      home.change({
        ...home.value,
        text: [text.trim() && text, written].filter(Boolean).join("\n\n"),
        ...(ids.length && { files: [...had, ...ids] }),
      });
    }
    // The chat has it now. A saved draft stays as it is.
    if (!saved) draft.clear();
    go("/");
  };

  const close = () => {
    if (busy) {
      if (offline) done(later);
    } else if (!draft.kept) done("This computer did not keep what you wrote.");
    else if (!saved && !empty)
      done("Your draft is kept. New idea opens it again.");
    else if (saved && JSON.stringify(now) !== JSON.stringify(writtenIn(saved)))
      done("What you changed is kept on this computer. It is not saved yet.");
    onClose();
  };

  const changed = JSON.stringify(now) !== JSON.stringify(writtenIn(saved));
  const heading = saved ? saved.title : starts ? "New idea" : "Suggest an idea";

  return (
    <SidePanel
      open
      wide
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={heading}
      footer={
        <div className={styles.foot}>
          <p className={styles.note}>
            {starts
              ? "Sending starts the Shaper on this idea and its files."
              : `Sending shares it with ${who}. Nothing runs until it is accepted.`}
            {starts && may(me, "costs", "view") && appId && (
              <Price appId={appId} />
            )}
          </p>
          <p className={styles.note} role="status">
            {busy && offline
              ? `No connection. ${later}`
              : files.busy
                ? "Waiting for files to finish uploading"
                : changed
                  ? "Unsaved changes"
                  : saved
                    ? "Draft saved"
                    : "Not saved yet"}
          </p>
          {refused && (
            <p role="alert" className={styles.error}>
              {refused}
            </p>
          )}
          <div className={styles.line}>
            <Button variant="quiet" disabled={!!busy} onClick={discard}>
              {saved ? "Delete draft" : "Discard"}
            </Button>
            <Button variant="quiet" disabled={!!busy} onClick={talk}>
              Talk it through
            </Button>
            <Button
              className={styles.end}
              busy={busy === "save"}
              disabled={!!busy || files.busy || !appId}
              onClick={save}
            >
              Save draft
            </Button>
            <Button
              variant="main"
              busy={busy === "send"}
              disabled={!!busy || files.busy || !appId}
              onClick={() => void send()}
            >
              {starts ? "Send to discovery" : "Send as a suggestion"}
            </Button>
          </div>
        </div>
      }
    >
      <div className={styles.form}>
        <p className={styles.line}>
          <Status tone="neutral" word="Draft" />
          <span className={styles.number}>{saved?.number ?? "New draft"}</span>
        </p>
        <p className={styles.info}>
          {starts
            ? "This is a draft. Only you can see it, and nothing runs, until you send it to discovery."
            : `This is a draft. Only you can see it until you send it to ${who}.`}
        </p>
        {keptNote && (
          <p className={styles.line} role="status">
            {saved
              ? "You changed this earlier and did not save it."
              : "You wrote this earlier and did not send it."}
            <LinkButton onClick={startAgain}>
              {saved ? "Back to what is saved" : "Start again"}
            </LinkButton>
          </p>
        )}
        {!saved && !app && apps.length > 1 && (
          <Choice
            small
            label="App"
            options={apps.map((one) => ({ value: one.id, label: one.name }))}
            value={appId}
            onValueChange={(next) => change({ appId: next })}
          />
        )}
        <TextField
          ref={titleField}
          label="Title"
          hint="Required"
          placeholder="For example: Bulk refunds from a CSV"
          value={now.title}
          {...(missing && !title && { error: "Give the idea a title." })}
          onChange={(event) => change({ title: event.target.value })}
        />
        {like && (
          <div className={styles.like} role="status">
            <span>
              Looks like {like.number} · {like.title}
            </span>
            <Button variant="quiet" onClick={() => onOpen(like)}>
              Open it
            </Button>
          </div>
        )}
        <TextArea
          ref={problemField}
          label="The problem"
          hint="Required to send. One or two sentences: what is hard today, and for whom."
          value={now.problem}
          {...(missing === "send" &&
            !problem && {
              error: "Describe the problem before sending it on.",
            })}
          onChange={(event) => change({ problem: event.target.value })}
        />
        <TextField
          label="Who it is for (optional)"
          placeholder="For example: support staff, merchants"
          value={now.whoFor}
          onChange={(event) => change({ whoFor: event.target.value })}
        />
        <section className={styles.part} aria-label="Supporting material">
          <h3 className={styles.head}>Supporting material</h3>
          <p className={styles.text}>
            Research, support threads, sketches or data. Files stay with the
            draft; when it is sent, the Shaper reads the ones you allow.
          </p>
          <Files
            files={files.files}
            onFiles={files.onFiles}
            onLink={files.onLink}
            onForAgent={files.onForAgent}
            onRemove={files.onRemove}
            onRetry={files.onRetry}
            offline={offline}
          />
          {files.error && (
            <p role="alert" className={styles.error}>
              {files.error}
            </p>
          )}
        </section>
        <section className={styles.part} aria-label="Planning">
          <h3 className={styles.head}>Planning</h3>
          <Choice
            small
            label="When"
            options={horizons.map((one) => ({
              value: one.id,
              label: one.title,
            }))}
            value={now.horizon}
            onValueChange={(next) => change({ horizon: next as Horizon })}
          />
          <TextField
            label="Goal (optional)"
            placeholder="For example: Fewer support requests"
            value={now.goal}
            onChange={(event) => change({ goal: event.target.value })}
          />
          {goals.length > 0 && (
            <p className={styles.line}>
              <span className={styles.note}>Used before:</span>
              {goals.map((goal) => (
                <LinkButton key={goal} onClick={() => change({ goal })}>
                  {goal}
                </LinkButton>
              ))}
            </p>
          )}
          <dl className={styles.facts}>
            <div>
              <dt>App</dt>
              <dd>{its?.name}</dd>
            </div>
            {!me.alone && (
              <div>
                <dt>Owner</dt>
                <dd>You ({me.person.name})</dd>
              </div>
            )}
          </dl>
        </section>
        {first.dialog}
      </div>
    </SidePanel>
  );
}
