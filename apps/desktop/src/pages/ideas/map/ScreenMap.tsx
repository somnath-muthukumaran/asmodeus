// The menu of the app today beside the menu with an idea, and what people said
// about it.
import type {
  Document,
  DocumentComment,
  Idea,
  InboxCard,
  PersonShort,
} from "@asmodeus/contracts";
import {
  Button,
  Fold,
  LinkButton,
  PageState,
  PlaceList,
  SidePanel,
  TextField,
  Written,
} from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { counts } from "../../../parts/decision/Counting.tsx";
import { Decision } from "../../../parts/decision/Decision.tsx";
import { rightsOf } from "../../../parts/decision/rights.ts";
import { later } from "../../home/useRun.ts";
import { whoDecides } from "../../inbox/words.ts";
import ticketStyles from "../../tickets/ticket/Ticket.module.css";
import { Ask } from "../requirements/Ask.tsx";
import { isOpen, Remarks, type Say } from "../requirements/Remarks.tsx";
import { partOf, screensOf, summaryOf, todayOf, withIdea } from "./places.ts";
import styles from "./ScreenMap.module.css";

const whole = { part: "map", name: "The whole map" };

export function ScreenMap(props: {
  idea: Idea;
  document: Document;
  /** The decision about it: open, or one that can still be taken back. */
  card: InboxCard | undefined;
  people: PersonShort[];
  mayChange: boolean;
  /** What happens to it now, such as "An agent works on it". */
  at: string | undefined;
  reload: () => void;
}) {
  const { document, reload } = props;
  // What other ideas change is worked out when it is read.
  const read = useLoaded<Document>(`/documents/${document.id}`, [
    "document",
    "idea",
  ]);
  const comments = useLoaded<DocumentComment[]>(
    `/documents/${document.id}/comments`,
    ["document_comment", "document"],
  );
  const again = () => {
    read.reload();
    comments.reload();
    reload();
  };
  const failed = read.error ?? comments.error;
  if (failed) {
    return (
      <PageState
        kind="error"
        text={failed}
        action={<Button onClick={again}>Try again</Button>}
      />
    );
  }
  if (!read.data || !comments.data) return <PageState kind="loading" />;
  return (
    <Whole
      {...props}
      document={read.data}
      comments={comments.data}
      reload={again}
    />
  );
}

function Whole({
  idea,
  document,
  comments,
  card,
  people,
  mayChange,
  at,
  reload,
}: Parameters<typeof ScreenMap>[0] & { comments: DocumentComment[] }) {
  const { me, go, done } = useParts();
  const { outbox, connection } = useSession();
  const [part, setPart] = useState<string>();
  const [opened, setOpened] = useState<string>();
  const [asking, setAsking] = useState<string>();
  const [settled, setSettled] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const screens = screensOf(document);
  const chosen = screens.find((one) => partOf(one) === part);
  const about = chosen ? { part: partOf(chosen), name: chosen.name } : whole;
  const draft = useDraft(
    me.person.id,
    `document/${document.id}/comment/${about.part}`,
    "",
  );
  const open = comments.filter(isOpen);
  const shown = settled ? comments : open;
  const answered = !!card && counts(card.decision);
  const may = card && rightsOf(card, card.decision, me, []);
  const same = document.sameScreens ?? [];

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
  const comment = async () => {
    const text = draft.value.trim();
    if (!text) return;
    const kept = await say(
      "comment-on-document",
      { documentId: document.id, partId: about.part, words: about.name, text },
      "The comment",
    );
    if (kept) draft.clear();
  };

  const state = answered
    ? "The answer is in. It counts in a moment."
    : card
      ? whoDecides({ card }, { me: me.person.id, alone: me.alone, people }) ||
        "Waits for your yes"
      : (at ??
        (document.state === "signed" ? "Approved" : "It is still being made"));

  return (
    <div className={ticketStyles.overview}>
      <div className={styles.top}>
        <span className={styles.about}>
          <h2 className={ticketStyles.heading}>Screen map</h2>
          <span>
            {summaryOf(document.screens ?? []) || "No screen changes"}
          </span>
          <span className={ticketStyles.quiet}>
            v{document.version} · {state}
          </span>
        </span>
        {card && (answered || may?.may || may?.standAs) && (
          <Button
            variant={answered ? "normal" : "main"}
            onClick={() => setOpened(card.decision.id)}
          >
            {answered ? "Open the decision" : "Decide"}
          </Button>
        )}
      </div>
      <div className={styles.maps}>
        <PlaceList
          title="Today"
          places={todayOf(document)}
          empty={
            document.menu
              ? "The app has no screens yet."
              : "Nobody has listed the screens of this app."
          }
        />
        <PlaceList
          title="With this idea"
          current={chosen && part}
          onComment={(id) => {
            setPart(id === part ? undefined : id);
            field.current?.focus();
          }}
          places={withIdea(
            document,
            (id) => open.filter((one) => one.partId === id).length,
            (screen) => {
              const others = same.filter((one) => one.screenId === screen);
              return (
                others.length > 0 && (
                  <span className={styles.same}>
                    Also changed by{" "}
                    {others.map((one, i) => (
                      <span key={one.ideaId}>
                        {i > 0 && ", "}
                        <LinkButton
                          onClick={() => go(`/ideas/${one.number}?tab=map`)}
                        >
                          {one.number} {one.title}
                        </LinkButton>
                      </span>
                    ))}
                  </span>
                )
              );
            },
          )}
        />
      </div>
      <section className={styles.comments} aria-label="Comments">
        <div className={ticketStyles.line}>
          <h3 className={ticketStyles.heading}>Comments</h3>
          {comments.length > open.length && (
            <span className={ticketStyles.end}>
              <Button variant="quiet" onClick={() => setSettled(!settled)}>
                {settled ? "Hide resolved comments" : "Show resolved comments"}
              </Button>
            </span>
          )}
        </div>
        <Remarks
          comments={shown}
          people={people}
          mayChange={mayChange}
          say={say}
          onAsk={(one) =>
            setAsking(`${one.words}” and the comment “${one.text}`)
          }
          about={(one, words) =>
            one.outdated
              ? `About ${words}, which has changed since`
              : `About ${one.partId === whole.part ? "the whole map" : words}`
          }
        />
        <form
          className={styles.write}
          onSubmit={(event) => {
            event.preventDefault();
            void comment();
          }}
        >
          <TextField
            ref={field}
            label={chosen ? `About ${chosen.name}` : "About the whole map"}
            placeholder="Say what you think"
            value={draft.value}
            maxLength={5000}
            onChange={(event) => draft.change(event.target.value)}
          />
          <Button type="submit" disabled={!draft.value.trim()}>
            Comment
          </Button>
          {chosen && (
            <Button variant="quiet" onClick={() => setPart(undefined)}>
              About the whole map
            </Button>
          )}
        </form>
      </section>
      {document.content && (
        <Fold title="What the agent wrote about it">
          <Written text={document.content} />
        </Fold>
      )}
      {card && (
        <SidePanel
          open={opened === card.decision.id}
          onOpenChange={(now) => setOpened(now ? card.decision.id : undefined)}
          title="Menu and screens"
        >
          <Decision card={card} now={Date.now()} />
        </SidePanel>
      )}
      {asking && (
        <Ask
          idea={idea}
          documentId={document.id}
          about="the screen map"
          words={asking}
          // A map is changed with the decision, not word by word.
          maySteer={false}
          onClose={() => setAsking(undefined)}
        />
      )}
    </div>
  );
}
