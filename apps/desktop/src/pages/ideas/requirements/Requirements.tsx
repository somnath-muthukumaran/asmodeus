// The requirements of an idea: an outline, the sections with what people said
// about them, and the bar with the next step.
import type {
  Document,
  DocumentComment,
  DocumentPart,
  Idea,
  InboxCard,
  PersonShort,
  Suggestion,
} from "@asmodeus/contracts";
import {
  Button,
  type ChosenWords,
  Count,
  DocumentParts,
  Flag,
  IconButton,
  Menu,
  PageState,
  SidePanel,
  Status,
  Written,
} from "@asmodeus/ui";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { counts } from "../../../parts/decision/Counting.tsx";
import { Decision } from "../../../parts/decision/Decision.tsx";
import { rightsOf } from "../../../parts/decision/rights.ts";
import { saveText } from "../../../shell/index.ts";
import { later } from "../../home/useRun.ts";
import { count } from "../../tickets/words.ts";
import { Ask } from "./Ask.tsx";
import { Editor } from "./Editor.tsx";
import { Chosen, isOpen, Remarks, type Say } from "./Remarks.tsx";
import styles from "./Requirements.module.css";
import { Suggested } from "./Suggested.tsx";
import { numberOf, type Section, sectionsOf } from "./text.ts";
import { Choosing, type Look, Older, placeOf } from "./Versions.tsx";
import "../../../parts/print.css";

const states = {
  writing: { tone: "neutral", word: "Being written" },
  in_review: { tone: "warn", word: "Waiting for a yes" },
  signed: { tone: "good", word: "Signed" },
} as const;

export type RequirementsProps = {
  idea: Idea;
  document: Document;
  /** The decision about this text: open, or one that can still be taken back. */
  card: InboxCard | undefined;
  people: PersonShort[];
  mayChange: boolean;
  maySteer: boolean;
  /** What happens to it now, such as "An agent works on it". */
  at: string | undefined;
  /** Who changes and signs it, for those who may not. */
  who: string;
  /** Another way to look at it, such as at what is being written. */
  end?: ReactNode;
  reload: () => void;
};

const none: never[] = [];

export function Requirements(props: RequirementsProps) {
  const { document } = props;
  const read = useLoaded<Document>(`/documents/${document.id}`, [
    "document",
    "decision",
  ]);
  const comments = useLoaded<DocumentComment[]>(
    `/documents/${document.id}/comments`,
    ["document_comment", "document"],
  );
  const suggestions = useLoaded<Suggestion[]>(
    `/documents/${document.id}/suggestions`,
    ["suggestion", "document"],
  );
  const versions = useLoaded<Document[]>(`/documents/${document.id}/versions`, [
    "document",
  ]);
  const all = [read, comments, suggestions, versions];
  const failed = all.map((one) => one.error).find(Boolean);
  if (failed) {
    return (
      <PageState
        kind="error"
        text={failed}
        action={
          <Button
            onClick={() => {
              for (const one of all) one.reload();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }
  if (!read.data || !comments.data || !suggestions.data || !versions.data)
    return <PageState kind="loading" />;
  return (
    <Text
      {...props}
      document={read.data}
      comments={comments.data}
      suggestions={suggestions.data}
      versions={versions.data}
      again={() => {
        for (const one of all) one.reload();
        props.reload();
      }}
    />
  );
}

function Text({
  idea,
  document,
  comments,
  suggestions,
  versions,
  card,
  people,
  mayChange,
  maySteer,
  at,
  who,
  end,
  again,
}: RequirementsProps & {
  comments: DocumentComment[];
  suggestions: Suggestion[];
  versions: Document[];
  again: () => void;
}) {
  const { me, address, done } = useParts();
  const { outbox, connection } = useSession();
  const box = useRef<HTMLElement>(null);
  const [showing, setShowing] = useState(true);
  const [settled, setSettled] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [chosen, setChosen] = useState<{
    words: ChosenWords;
    writing: boolean;
  }>();
  const [asking, setAsking] = useState<{ words?: string }>();
  /** The card that is open beside the text. The next one does not open itself. */
  const [opened, setOpened] = useState<string>();
  const deciding = !!card && opened === card.decision.id;
  const [printing, setPrinting] = useState(false);
  const [look, setLook] = useState<Look>({ kind: "now" });
  const [now, setNow] = useState(
    () => sectionsOf(document.parts ?? none).find((one) => one.name)?.id ?? "",
  );

  const sections = useMemo(
    () => sectionsOf(document.parts ?? none),
    [document.parts],
  );
  const parts = document.parts ?? none;
  const open = comments.filter(isOpen);
  const there = open.filter((one) => !one.outdated);
  const marked = there.filter((one) => one.notRight);
  const said = open.filter((one) => !one.notRight);
  const shown = settled ? comments : open;
  const offered = suggestions.filter((one) => one.state === "open");
  /** Without a part of its own it stands in front of everything, or at the end. */
  const apart = offered.filter(
    (one) => !parts.some((part) => part.id === one.partId),
  );
  /** Comments whose part is gone stand at the end. */
  const lost = shown.filter(
    (one) => !parts.some((part) => part.id === one.partId),
  );
  const points = parts.filter((part) =>
    document.points?.some((point) => point.number === numberOf(part)),
  ).length;

  const goTo = useCallback((selector: string) => {
    const place = box.current?.querySelector(selector);
    place?.scrollIntoView?.({ block: "start" });
    if (place instanceof HTMLElement) place.focus({ preventScroll: true });
  }, []);

  // A link to words opens the text there.
  const query = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const wanted = query.get("part");
  const news = query.get("show") === "suggestion";
  useEffect(() => {
    if (wanted) goTo(`[data-part="${CSS.escape(wanted)}"]`);
    else if (news) goTo("[data-suggestion]");
  }, [wanted, news, goTo]);

  /** The last heading that has passed the top is the section that is read. */
  const follow = () => {
    const place = box.current;
    if (!place) return;
    const top = place.getBoundingClientRect().top;
    const heads = [
      ...place.querySelectorAll<HTMLElement>("[data-section]"),
    ].map((one) => ({
      id: one.dataset.section ?? "",
      top: one.getBoundingClientRect().top - top,
    }));
    // At the end the last sections never reach the top.
    const end =
      place.scrollTop + place.clientHeight >= place.scrollHeight - 2 &&
      place.scrollTop > 0;
    const reached = heads.filter((one) => one.top <= 60).at(-1) ?? heads[0];
    setNow((was) => {
      const old = heads.find((one) => one.id === was);
      if (end && old && old.top >= 0) return was;
      return (end ? heads.at(-1) : reached)?.id ?? was;
    });
  };

  const reload = useRef(again);
  reload.current = again;
  const say = useCallback<Say>(
    async (path, body, what) => {
      try {
        if (connection.wait) done(later);
        await outbox.command(`/commands/${path}`, body, what);
        reload.current();
        return true;
      } catch (error) {
        done(plain(error));
        return false;
      }
    },
    [outbox, connection.wait, done],
  );
  const choose = useCallback(
    (words: ChosenWords, writing = false) => setChosen({ words, writing }),
    [],
  );
  const show = (next: Look) => {
    setChosen(undefined);
    setEditing(undefined);
    setLook(next);
    box.current?.scrollTo?.({ top: 0 });
  };
  const suggest = useCallback(
    (id: string) => goTo(`[data-suggestion="${CSS.escape(id)}"]`),
    [goTo],
  );
  const mark = useCallback(
    (id: string) => {
      setShowing(true);
      setTimeout(() => goTo(`[data-comment="${CSS.escape(id)}"]`));
    },
    [goTo],
  );

  const copy = async (part?: string) => {
    const link = `asmodeus://open/ideas/${idea.number}?tab=requirements${part ? `&part=${part}` : ""}`;
    try {
      await navigator.clipboard.writeText(link);
      done(part ? "Link to these words copied." : "Link copied.");
    } catch {
      done("Could not copy.");
    }
  };
  const save = async () => {
    const name = `${idea.number}-requirements-v${document.version}.md`;
    try {
      if (await saveText(name, document.content ?? "")) done(`Saved ${name}.`);
    } catch {
      done("The file could not be saved.");
    }
  };
  useEffect(() => {
    if (!printing) return;
    window.print();
    const stop = () => setPrinting(false);
    // The app window prints on its own and does not say when it is done.
    const over = setTimeout(stop, 60_000);
    window.addEventListener("afterprint", stop);
    return () => {
      clearTimeout(over);
      window.removeEventListener("afterprint", stop);
    };
  }, [printing]);

  const below = (partId: string) => (
    <>
      {chosen?.words.partId === partId && (
        <Chosen
          key={`${chosen.words.words} ${chosen.writing}`}
          documentId={document.id}
          chosen={chosen.words}
          writing={chosen.writing}
          point={isPoint(parts, partId)}
          say={say}
          onAsk={() => {
            setAsking({ words: chosen.words.words });
            setChosen(undefined);
          }}
          onLink={() => {
            void copy(partId);
            setChosen(undefined);
          }}
          onClose={() => setChosen(undefined)}
        />
      )}
      <Suggested
        suggestions={offered.filter((one) => one.partId === partId)}
        people={people}
        mayChange={mayChange}
        say={say}
      />
      {showing && (
        <Remarks
          comments={shown.filter((one) => one.partId === partId)}
          people={people}
          mayChange={mayChange}
          say={say}
          onAsk={(one) =>
            setAsking({ words: `${one.words}” and the comment “${one.text}` })
          }
        />
      )}
    </>
  );

  const state = states[document.state];
  const may = card
    ? rightsOf(
        card,
        card.decision,
        me,
        document.authorId ? [document.authorId] : [],
      )
    : undefined;

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <Choosing
          now={document}
          all={versions}
          look={look}
          onLook={(next) => {
            // What somebody is in the middle of writing is not thrown away.
            if (editing) done("Save the section first, or cancel it.");
            else show(next);
          }}
        />
        <Status tone={state.tone} word={state.word} />
        {at && <span className={styles.quiet}>{at}</span>}
        {(document.outdatedBy?.length ?? 0) > 0 && (
          <Flag tone="warn" word="Older than what it was made from" />
        )}
        <span className={styles.end}>
          {end}
          <Button onClick={() => setAsking({})}>Ask the agent</Button>
          <Button
            aria-pressed={showing}
            onClick={() => setShowing(!showing)}
            title={showing ? "Hide comments" : "Show comments"}
          >
            Comments{" "}
            <Count
              count={open.length}
              label={count(open.length, "open comment")}
            />
          </Button>
          <Menu
            align="end"
            trigger={
              <IconButton icon="more" label="More for these requirements" />
            }
            items={[
              { label: "Export as Markdown", onSelect: () => void save() },
              { label: "Export as PDF", onSelect: () => setPrinting(true) },
              { label: "Copy link", onSelect: () => void copy() },
              ...(comments.length > open.length
                ? [
                    {
                      label: settled
                        ? "Hide resolved comments"
                        : "Show resolved comments",
                      onSelect: () => {
                        setSettled(!settled);
                        setShowing(true);
                      },
                    },
                  ]
                : []),
            ]}
          />
        </span>
      </div>
      {look.kind !== "now" && (
        <Older
          key={look.version}
          now={document}
          look={look}
          place={placeOf(
            versions.find((one) => one.version === look.version) ?? document,
            document,
            versions,
          )}
          onNow={() => show({ kind: "now" })}
        />
      )}
      <div className={styles.body} hidden={look.kind !== "now"}>
        <nav className={styles.outline} aria-label="Sections">
          <ul>
            {sections
              .filter((one) => one.name)
              .map((one) => {
                const has = (partId: string | undefined) =>
                  one.body.some((part) => part.id === partId);
                const about = open.filter((it) => has(it.partId)).length;
                const news = offered.filter((it) => has(it.partId)).length;
                return (
                  <li key={one.id}>
                    <button
                      type="button"
                      className={styles.jump}
                      aria-current={now === one.id || undefined}
                      onClick={() => {
                        setNow(one.id);
                        goTo(`[data-head="${CSS.escape(one.id)}"]`);
                      }}
                    >
                      {one.name}
                      {about + news > 0 && (
                        <Count
                          count={about + news}
                          label={[
                            about > 0 && count(about, "open comment"),
                            news > 0 && count(news, "suggestion"),
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        />
                      )}
                    </button>
                  </li>
                );
              })}
          </ul>
        </nav>
        <article
          ref={box}
          aria-label="Requirements"
          className={styles.text}
          onScroll={follow}
        >
          {!sections.length && <Written text={document.content ?? ""} />}
          {apart.length > 0 && (
            <section
              className={styles.section}
              aria-label="Suggested for the start, or for words that are gone"
            >
              <Suggested
                suggestions={apart}
                people={people}
                mayChange={mayChange}
                say={say}
              />
            </section>
          )}
          {sections.map((one, place) => (
            <section
              key={one.id}
              className={styles.section}
              data-section={one.id}
              aria-label={one.name || "Before the first section"}
            >
              {one.name && (
                <div className={styles.head}>
                  <h3 data-head={one.id} tabIndex={-1}>
                    {sections[0]?.name ? place + 1 : place}.{" "}
                    {one.name.replace(/^\d+[.)]\s*/, "")}
                  </h3>
                  {editing !== one.id && (
                    <>
                      {mayChange && (
                        <Button
                          variant="quiet"
                          aria-label={`Edit ${one.name}`}
                          onClick={() => {
                            setChosen(undefined);
                            setEditing(one.id);
                          }}
                        >
                          Edit
                        </Button>
                      )}
                      {one.body[0] && (
                        <Button
                          variant="quiet"
                          aria-label={`Comment on ${one.name}`}
                          onClick={() => {
                            const [part] = one.body;
                            const words = part && startOf(part, box.current);
                            if (words) choose(words, true);
                          }}
                        >
                          Comment
                        </Button>
                      )}
                    </>
                  )}
                </div>
              )}
              {editing === one.id ? (
                <Editor
                  document={document}
                  section={one}
                  onClose={() => setEditing(undefined)}
                  onSaved={again}
                />
              ) : (
                <Body
                  section={one}
                  // Only a section with something to show below is drawn again.
                  comments={`${key(shown, one, showing)} ${offers(offered, one)}`}
                  marks={open}
                  chosen={
                    one.body.some((p) => p.id === chosen?.words.partId)
                      ? chosen
                      : undefined
                  }
                  below={below}
                  onChoose={choose}
                  onMark={mark}
                />
              )}
            </section>
          ))}
          {showing && lost.length > 0 && (
            <section className={styles.section} aria-label="Lost their words">
              <div className={styles.head}>
                <h3>Comments on words that are gone</h3>
              </div>
              <Remarks
                comments={lost}
                people={people}
                mayChange={mayChange}
                say={say}
                onAsk={(one) => setAsking({ words: one.text })}
              />
            </section>
          )}
        </article>
      </div>
      {!editing && look.kind === "now" && (
        <Foot
          // What was marked on the card counts when it closes.
          key={String(deciding)}
          document={document}
          card={card}
          points={points}
          marked={marked}
          said={said}
          offered={offered}
          onSuggestion={suggest}
          signed={versions.find((one) => one.state === "signed")?.version}
          own={!!may?.own && !may.may}
          may={!!may && (may.may || !!may.standAs)}
          mayChange={mayChange}
          who={who}
          onDecide={() => setOpened(card?.decision.id)}
          onMark={mark}
        />
      )}
      {card && (
        <SidePanel
          open={deciding}
          onOpenChange={(open) =>
            setOpened(open ? card.decision.id : undefined)
          }
          title="Is this what you want?"
        >
          <Decision card={card} now={Date.now()} />
        </SidePanel>
      )}
      {asking && (
        <Ask
          idea={idea}
          documentId={document.id}
          about="the requirements"
          words={asking.words}
          maySteer={maySteer}
          onClose={() => setAsking(undefined)}
        />
      )}
      {printing &&
        createPortal(
          <div data-printed="" className={styles.printed}>
            <Written text={document.content ?? ""} />
          </div>,
          window.document.body,
        )}
    </div>
  );
}

const isPoint = (parts: DocumentPart[], id: string) => {
  const part = parts.find((one) => one.id === id);
  return !!part && numberOf(part) !== undefined;
};

/** What stands at the start of a part, for a comment on all of it. */
function startOf(
  part: DocumentPart,
  box: HTMLElement | null,
): ChosenWords | undefined {
  const shown = box?.querySelector(`[data-part="${CSS.escape(part.id)}"]`);
  const first = shown?.querySelector("th, td, li, p, h4, h5, h6, code");
  const words = ((first ?? shown)?.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  return words ? { partId: part.id, words, before: "" } : undefined;
}

/** Changes when the suggestions of a section do. */
const offers = (offered: Suggestion[], section: Section) =>
  offered
    .filter((one) => section.body.some((part) => part.id === one.partId))
    .map((one) => `${one.id} ${one.revision} ${one.outdated}`)
    .join();

/** Changes when the comments of a section do. */
const key = (
  comments: DocumentComment[],
  section: Section,
  showing: boolean,
) =>
  showing
    ? comments
        .filter((one) => section.body.some((part) => part.id === one.partId))
        .map((one) => `${one.id} ${one.revision} ${one.outdated}`)
        .join()
    : "";

type BodyProps = {
  section: Section;
  comments: string;
  marks: DocumentComment[];
  chosen: object | undefined;
  below: (partId: string) => React.ReactNode;
  onChoose: (words: ChosenWords) => void;
  onMark: (id: string) => void;
};

/** A long text stays quick: a section is drawn again only when it is touched. */
const Body = memo(
  function Body({ section, marks, below, onChoose, onMark }: BodyProps) {
    return (
      <DocumentParts
        parts={section.body}
        marks={marks.filter((one) => !one.outdated)}
        onMark={onMark}
        onChoose={onChoose}
        below={below}
      />
    );
  },
  (a, b) =>
    a.section === b.section &&
    a.comments === b.comments &&
    a.chosen === b.chosen &&
    a.marks.length === b.marks.length &&
    a.onChoose === b.onChoose &&
    a.onMark === b.onMark,
);

const affectedWords = (affected: NonNullable<Document["affects"]>) =>
  affected.map((one) => `${one.number} ${one.title}`).join(", ");

function Foot({
  document,
  card,
  points,
  marked,
  said,
  offered,
  onSuggestion,
  signed,
  own,
  may,
  mayChange,
  who,
  onDecide,
  onMark,
}: {
  document: Document;
  card: InboxCard | undefined;
  points: number;
  marked: DocumentComment[];
  said: DocumentComment[];
  /** Suggestions that nobody has answered. */
  offered: Suggestion[];
  onSuggestion: (id: string) => void;
  /** The last version that was signed. */
  signed: number | undefined;
  /** The reader changed the text, and somebody else has to sign it. */
  own: boolean;
  may: boolean;
  mayChange: boolean;
  who: string;
  onDecide: () => void;
  onMark: (id: string) => void;
}) {
  const { me } = useParts();
  const looked = useDraft<Record<string, string>>(
    me.person.id,
    `decision/${card?.decision.id ?? ""}/assumed`,
    {},
  );
  const assumed = document.facts.filter((one) => one.trust === "assumed");
  const left = may
    ? assumed.filter((one) => !looked.value[one.text]).length
    : assumed.length;
  const version = `v${document.version}`;
  const line = [
    points > 0 && `${count(points, "point")}, one yes for all of them`,
    left > 0 && `${count(left, "assumption")} open`,
    marked.length > 0 &&
      `${count(marked.length, "point is", "points are")} marked “Not like this”`,
    offered.length > 0 && `${count(offered.length, "suggestion")} open`,
    signed !== undefined &&
      signed < document.version &&
      `v${signed} is in use until this one is signed`,
  ].filter(Boolean);
  const answered = !!card && counts(card.decision);
  const [mark] = marked;
  const [comment] = said;
  const [suggestion] = offered;
  const affected = document.affects ?? [];
  return (
    <div className={styles.foot}>
      <span>
        {answered
          ? "The answer is in. It counts in a moment."
          : card
            ? line.join(" · ") || "One yes for the whole version"
            : document.state === "signed"
              ? `${version} is signed. An edit starts a new version.`
              : "It is still being written."}
      </span>
      {card && !answered && (left > 0 || mark || comment || suggestion) && (
        <Menu
          trigger={<Button variant="quiet">What is left</Button>}
          items={[
            ...(left > 0 && may
              ? [
                  {
                    label: `${count(left, "assumption")} to look at`,
                    onSelect: onDecide,
                  },
                ]
              : []),
            ...(mark
              ? [
                  {
                    label: `${count(marked.length, "point is", "points are")} marked “Not like this”`,
                    onSelect: () => onMark(mark.id),
                  },
                ]
              : []),
            ...(suggestion
              ? [
                  {
                    label: `${count(offered.length, "suggestion")} to accept or reject`,
                    onSelect: () => onSuggestion(suggestion.id),
                  },
                ]
              : []),
            ...(comment
              ? [
                  {
                    label: `${count(said.length, "comment is", "comments are")} open`,
                    onSelect: () => onMark(comment.id),
                  },
                ]
              : []),
          ]}
        />
      )}
      <span className={styles.end}>
        {!mayChange && !may && !answered && (
          <span className={styles.quiet}>{who} You can comment.</span>
        )}
        {answered && <Button onClick={onDecide}>Open the decision</Button>}
        {own && !answered && (
          <span className={styles.quiet}>
            You changed this text, so somebody else signs it.
          </span>
        )}
        {affected.length > 0 && !answered && (
          <span className={styles.quiet} title={affectedWords(affected)}>
            A yes marks {count(affected.length, "ticket")} as out of date
          </span>
        )}
        {card && may && !answered && (
          // What was suggested is settled first, and then the whole is signed.
          <Button
            variant="main"
            onClick={() =>
              suggestion && mayChange && !mark
                ? onSuggestion(suggestion.id)
                : onDecide()
            }
          >
            {mark
              ? "Ask for changes"
              : suggestion && mayChange
                ? "Go to the suggestion"
                : "Decide"}
          </Button>
        )}
      </span>
    </div>
  );
}
