// One screen: its bar, its states, the picture with its pins, and what people
// said about it.
import type {
  InboxCard,
  PersonShort,
  Screen,
  ScreenDetail,
  ScreenFileState,
} from "@asmodeus/contracts";
import {
  Button,
  PageState,
  PinnedScreen,
  type PinnedScreenPlace,
  SidePanel,
  Spinner,
  Status,
  TextArea,
  ViewSwitch,
} from "@asmodeus/ui";
import { useEffect, useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { ActButton } from "../../../parts/ActButton.tsx";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { counts } from "../../../parts/decision/Counting.tsx";
import { Decision } from "../../../parts/decision/Decision.tsx";
import { rightsOf } from "../../../parts/decision/rights.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { when } from "../../../parts/time.tsx";
import { later } from "../../home/useRun.ts";
import { whoDecides } from "../../inbox/words.ts";
import { count } from "../../tickets/words.ts";
import { draws, stateWords } from "../rows.ts";
import { Comments, NewComment } from "./Comments.tsx";
import { EditScreen } from "./chat/EditScreen.tsx";
import type { Designer } from "./chat/useDesigner.ts";
import { capital, fileOf, fileStates, namesOf, versionLine } from "./places.ts";
import styles from "./Workspace.module.css";

export type Say = (
  path: string,
  body: Record<string, unknown>,
  what: string,
) => Promise<boolean>;

type Props = {
  id: string;
  file: string;
  /** The comment that the address names. */
  comment: string | undefined;
  people: PersonShort[];
  all: Screen[];
  /** Left out when no idea is behind it that this person sees. */
  designer: Designer | undefined;
  onOpen: (changes: Record<string, string | undefined>) => void;
};

export function Viewer(props: Props) {
  const detail = useLoaded<ScreenDetail>(`/screens/${props.id}`, [
    "screen",
    "screen_comment",
    "decision",
    "stage_run",
    "idea",
    "drawing",
  ]);
  const inbox = useLoaded<{ cards: InboxCard[] }>("/inbox", ["decision"]);
  if (detail.error) {
    return (
      <PageState
        kind="error"
        text={detail.error}
        action={<Button onClick={detail.reload}>Try again</Button>}
      />
    );
  }
  if (!detail.data) return <PageState kind="loading" />;
  return (
    <Loaded
      {...props}
      detail={detail.data}
      card={inbox.data?.cards.find(
        (one) => one.decision.id === detail.data?.look?.id,
      )}
      reload={detail.reload}
    />
  );
}

const tall = 2400;

function Loaded({
  file,
  comment,
  people,
  all,
  designer,
  onOpen,
  detail,
  card,
  reload,
}: Props & {
  detail: ScreenDetail;
  card: InboxCard | undefined;
  reload: () => void;
}) {
  const { me, done } = useParts();
  const { api, outbox, connection } = useSession();
  const { screen, versions, comments } = detail;
  const state: ScreenFileState =
    fileStates.find((one) => one.value === file)?.value ?? "main";
  const [chosen, setChosen] = useState(comment);
  const [placing, setPlacing] = useState<PinnedScreenPlace>();
  const [whole, setWhole] = useState(false);
  const [panel, setPanel] = useState<"history" | "decision">();
  const [old, setOld] = useState<number>();
  const [compare, setCompare] = useState(false);
  const [asking, setAsking] = useState<string>();
  /** Its texts can be pointed at, and what is new in them is marked. */
  const [texts, setTexts] = useState(false);

  const earlier = versions.find((one) => one.version === old);
  const looking = earlier && !compare ? earlier : screen;
  const here = fileOf(looking, state);
  const { tone, word } = stateWords[looking.state];
  const name = namesOf(people, me.person.id);
  const answered = !!card && counts(card.decision);
  const rights = card && rightsOf(card, card.decision, me, []);
  const decides = answered || !!(rights?.may || rights?.standAs);
  const height = whole ? tall : 800;
  const mayChange = draws(me);
  const changed = (detail.changed ?? []).filter(
    (one) => one.fileState === state,
  );
  const mayRead = !!here && !here.broken && !earlier;
  const mode = mayRead && (mayChange || changed.length > 0) ? texts : false;
  const stateName = (
    fileStates.find((one) => one.value === state)?.label ?? ""
  ).toLowerCase();
  const point = { screenId: screen.id, fileState: state };
  /** On the empty sheet: nothing there, broken, or being drawn. */
  const nothing = (why: string, label: string, words: string) =>
    designer?.drawing(screen.id, state) ? (
      <span role="status" className={styles.end}>
        <Spinner />
        The Designer is working on it
      </span>
    ) : (
      <>
        <span>{why}</span>
        {designer && mayChange ? (
          <Button
            disabled={!!connection.wait}
            onClick={() => void designer.ask(words, [point])}
          >
            {label}
          </Button>
        ) : (
          designer && <span>An editor can ask the Designer for it.</span>
        )}
      </>
    );

  const pins = comments.map((one, index) => ({ one, sign: `${index + 1}` }));
  const seen = pins.filter(
    ({ one }) =>
      !earlier &&
      one.fileState === state &&
      (!one.resolvedAt || one.id === chosen),
  );
  const low = seen.some(({ one }) => one.y > 800);
  useEffect(() => {
    if (low) setWhole(true);
  }, [low]);

  const say: Say = async (path, body, what) => {
    try {
      if (connection.wait) done(later);
      await outbox.command(`/commands/${path}`, body, what);
      reload();
      return true;
    } catch (error) {
      done(plain(error));
      return false;
    }
  };
  const choose = (id: string) => {
    const to = comments.find((one) => one.id === id);
    setChosen(id);
    setOld(undefined);
    if (to && to.fileState !== state) onOpen({ state: to.fileState });
  };
  const together = detail.together
    .filter((id) => id !== screen.id)
    .flatMap((id) => all.find((one) => one.id === id)?.name ?? []);

  const sheet = (one: Screen, label: string) => {
    const shown = fileOf(one, state);
    return (
      <PinnedScreen
        label={label}
        address={shown?.address && api.at(shown.address)}
        empty={
          one.fingerprint
            ? `${fileStates.find((s) => s.value === state)?.label}: no file yet`
            : "The files of this screen are gone"
        }
        height={height}
      />
    );
  };

  return (
    <div className={styles.viewer}>
      <section className={styles.bar} aria-label="Chosen screen">
        <h2 className={styles.title}>{screen.name}</h2>
        <span className={styles.version}>v{looking.version}</span>
        <Status tone={tone === "quiet" ? "neutral" : tone} word={word} />
        <span className={styles.end}>
          {versions.length > 1 && (
            <Button variant="quiet" onClick={() => setPanel("history")}>
              History
            </Button>
          )}
          {detail.mayAskChange && !earlier && (
            <ActButton onClick={() => setAsking("")}>Request changes</ActButton>
          )}
          {card && decides && !earlier && (
            <Button variant="main" onClick={() => setPanel("decision")}>
              {answered ? "Open the decision" : "Decide"}
            </Button>
          )}
        </span>
      </section>
      <p className={styles.line}>
        {earlier
          ? `Version ${earlier.version} of ${versions[0]?.version}. ${capital(versionLine(earlier, name))}.`
          : answered
            ? "The answer is in. It counts in a moment."
            : card
              ? (whoDecides(
                  { card },
                  { me: me.person.id, alone: me.alone, people },
                ) || "Waits for your yes") +
                (together.length
                  ? `. One yes signs it together with ${together.join(", ")}`
                  : "")
              : screen.asked
                ? `${capital(name(screen.asked.personId))} asked for a change: ${screen.asked.note}`
                : screen.state === "signed"
                  ? `${capital(versionLine(screen, name))}. It is locked: a change starts the next version.`
                  : detail.ideaId
                    ? "It is being drawn. The card for the yes comes when all screens are ready."
                    : "No idea is changing this screen now."}
      </p>
      <div className={styles.tools}>
        <ViewSwitch
          label="State of the screen"
          value={state}
          onValueChange={(value) => {
            setPlacing(undefined);
            onOpen({ state: value === "main" ? undefined : value });
          }}
          options={fileStates.filter(
            ({ value }) =>
              value === "main" ||
              value === state ||
              (designer && mayChange) ||
              fileOf(screen, value) ||
              (earlier && fileOf(earlier, value)),
          )}
        />
        <span className={styles.end}>
          {earlier && (
            <>
              <Button onClick={() => setCompare(!compare)}>
                {compare
                  ? `Only version ${earlier.version}`
                  : "Compare with now"}
              </Button>
              <Button
                onClick={() => {
                  setOld(undefined);
                  setCompare(false);
                }}
              >
                Back to the newest
              </Button>
            </>
          )}
          <Button variant="quiet" onClick={() => setWhole(!whole)}>
            {whole ? "Show the top" : "Show the whole page"}
          </Button>
          {mayRead && (mayChange || changed.length > 0) && (
            <Button
              aria-pressed={mode}
              onClick={() => {
                setTexts(!mode);
                setPlacing(undefined);
              }}
            >
              {mayChange ? "Edit" : "What changed"}
            </Button>
          )}
          {here && !earlier && (
            <Button
              aria-pressed={!!placing}
              onClick={() => {
                setTexts(false);
                setPlacing(placing ? undefined : { x: 640, y: 200 });
              }}
            >
              Comment
            </Button>
          )}
        </span>
      </div>
      <div className={styles.stage}>
        {earlier && compare ? (
          <div className={styles.two}>
            <figure className={styles.side}>
              <figcaption>
                v{earlier.version} · {stateWords[earlier.state].word}
              </figcaption>
              {sheet(earlier, `Version ${earlier.version} of ${screen.name}`)}
            </figure>
            <figure className={styles.side}>
              <figcaption>
                v{screen.version} · {stateWords[screen.state].word}
              </figcaption>
              {sheet(screen, `Version ${screen.version} of ${screen.name}`)}
            </figure>
          </div>
        ) : earlier ? (
          sheet(earlier, `Version ${earlier.version} of ${screen.name}`)
        ) : mode && here ? (
          <EditScreen
            screen={screen}
            state={state}
            file={here}
            changed={changed}
            height={height}
            designer={designer}
            mayChange={mayChange}
            say={say}
          />
        ) : (
          <PinnedScreen
            label={`Picture of ${screen.name}`}
            address={
              here?.broken ? undefined : here?.address && api.at(here.address)
            }
            empty={
              here?.broken
                ? nothing(
                    here.broken,
                    "Ask the agent to fix it",
                    `Repair how it looks: ${stateName}. ${here.broken}`,
                  )
                : nothing(
                    "No file for this state yet",
                    "Ask the agent to draw it",
                    `Draw how it looks: ${stateName}.`,
                  )
            }
            height={height}
            pins={seen.map(({ one, sign }) => ({
              id: one.id,
              sign,
              x: one.x,
              y: one.y,
              quiet: !!one.resolvedAt,
              label: `Comment ${sign} by ${name(one.personId)}`,
            }))}
            chosen={chosen}
            onChoose={choose}
            placing={placing}
            onPlace={setPlacing}
          />
        )}
        {!earlier && (
          <aside className={styles.said} aria-label="Comments">
            {placing && (
              <NewComment
                screen={screen}
                state={state}
                place={placing}
                say={say}
                onClose={() => setPlacing(undefined)}
              />
            )}
            <Comments
              pins={pins}
              screen={screen}
              chosen={chosen}
              onChoose={choose}
              people={people}
              mayChange={mayChange}
              say={say}
              agent={
                draws(me) && detail.ideaId
                  ? (text) => {
                      if (!detail.mayAskChange) return false;
                      setAsking(text);
                      return true;
                    }
                  : undefined
              }
            />
          </aside>
        )}
      </div>
      <SidePanel
        open={panel === "history"}
        onOpenChange={(now) => setPanel(now ? "history" : undefined)}
        title={`Versions of ${screen.name}`}
      >
        <ol className={styles.versions}>
          {versions.map((one) => (
            <li key={one.version} className={styles.entryLine}>
              <span>
                <strong>v{one.version}</strong>{" "}
                {capital(versionLine(one, name))}
                <span className={styles.quiet}>
                  {" "}
                  · {when(new Date(one.updatedAt), new Date())}
                </span>
              </span>
              <Button
                aria-label={
                  one === versions[0]
                    ? "Show the newest version"
                    : `Compare version ${one.version} with now`
                }
                onClick={() => {
                  const newest = one === versions[0];
                  setOld(newest ? undefined : one.version);
                  setCompare(!newest);
                  setPlacing(undefined);
                  setPanel(undefined);
                }}
              >
                {one === versions[0] ? "Show" : "Compare"}
              </Button>
            </li>
          ))}
        </ol>
      </SidePanel>
      {card && (
        <SidePanel
          open={panel === "decision"}
          onOpenChange={(now) => setPanel(now ? "decision" : undefined)}
          title={
            detail.together.length > 1
              ? `${count(detail.together.length, "screen")}, one yes`
              : screen.name
          }
        >
          <Decision card={card} now={Date.now()} chosen />
        </SidePanel>
      )}
      {asking !== undefined && (
        <RequestChanges
          screen={screen}
          words={asking}
          say={say}
          onClose={() => setAsking(undefined)}
        />
      )}
    </div>
  );
}

function RequestChanges({
  screen,
  words,
  say,
  onClose,
}: {
  screen: Screen;
  /** What a comment says already. */
  words: string;
  say: Say;
  onClose: () => void;
}) {
  const { me, done } = useParts();
  const draft = useDraft(
    me.person.id,
    `screen/${screen.id}/change/${screen.version}`,
    "",
  );
  const [text, setText] = useState(words || draft.value);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const kept = await say(
      "request-screen-change",
      { screenId: screen.id, version: screen.version, note: text.trim() },
      "The change of a screen",
    );
    setBusy(false);
    if (!kept) return;
    draft.clear();
    done(`Version ${screen.version + 1} begins. The Designer reads your note.`);
    onClose();
  };
  return (
    <FormDialog
      title={`Request changes to ${screen.name}?`}
      description={
        screen.state === "signed"
          ? `Version ${screen.version} stays signed in the history. The next one needs a new yes.`
          : "The Designer draws the next version. It needs a new yes."
      }
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) void send();
          }}
        >
          <TextArea
            label="Say what should change. The Designer reads this."
            value={text}
            maxLength={5000}
            autoFocus
            onChange={(event) => {
              setText(event.target.value);
              draft.change(event.target.value);
            }}
          />
          <span className={styles.end}>
            <Button onClick={close}>Cancel</Button>
            <ActButton
              type="submit"
              variant="main"
              busy={busy}
              disabled={!text.trim()}
            >
              Request changes
            </ActButton>
          </span>
        </form>
      )}
    </FormDialog>
  );
}
