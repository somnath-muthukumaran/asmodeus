// One page: its text, what people say about it, and what is known of it.
import { may, type PageLink, type PageView } from "@asmodeus/contracts";
import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  Flag,
  LinkButton,
  PageHead,
  PageState,
  Path,
  TextArea,
  visible,
  Written,
} from "@asmodeus/ui";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { nameOf } from "../../parts/decision/state.ts";
import { Time } from "../../parts/time.tsx";
import { day } from "../arsenal/agents/words.ts";
import { useRun } from "../home/useRun.ts";
import styles from "./Knowledge.module.css";
import type { Known } from "./Knowledge.tsx";
import { above, agentsOf, count, placeOf, stateFlag } from "./words.ts";

/** A row that only names a value needs no dot in front. */
const bare = <></>;

/** The folders above, each of which opens. */
export function Way({
  known: { tree, open },
  folder,
  name,
}: {
  known: Known;
  folder: string | undefined;
  name: string;
}) {
  return (
    <div className={styles.path}>
      <Path
        steps={[
          { label: "Knowledge", onClick: () => open({}) },
          ...above(tree.folders, folder).map((one) => ({
            label: one.name,
            onClick: () => open({ folder: one.id }),
          })),
          { label: name },
        ]}
      />
    </div>
  );
}

export function OnePage({ known, id }: { known: Known; id: string }) {
  const { me, go, ask, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const { appId, tree, people, reload, open } = known;
  const path = `/apps/${appId}/knowledge/pages/${encodeURIComponent(id)}`;
  const found = useLoaded<PageView>(path, [
    "page",
    "page_comment",
    "knowledge_folder",
    "document",
    "app",
  ]);
  const view = found.data;
  if (!view) {
    return (
      <>
        <Way known={known} folder={undefined} name="Page" />
        <PageHead title="Page" />
        {found.error ? (
          <PageState
            kind="error"
            title="This page does not open"
            text={found.error}
            action={
              <Button onClick={() => open({})}>Go to the overview</Button>
            }
          />
        ) : (
          <PageState kind="loading" title="Loading the page" />
        )}
      </>
    );
  }
  const { line, versions, uses } = view;
  const idea = view.links.find((one) => one.kind === "idea");
  const wait = !!connection.wait;
  const decides =
    line.kind === "written" &&
    line.state === "in_review" &&
    may(me, "knowledge", "edit", line.ownerId);
  const by =
    line.changedById && !me.alone
      ? ` by ${line.changedById === me.person.id ? "you" : nameOf(line.changedById, people, me.person.id)}`
      : "";
  const last = versions.at(-1);
  const edited =
    line.kind === "screens"
      ? "Read from the menu of the app."
      : line.kind === "agreement"
        ? "Read from the code. It is fixed: a change makes a new version."
        : last && !last.byId
          ? `Written by an agent, ${day(last.at)}.`
          : line.changedAt && `Last edited${by}, ${day(line.changedAt)}.`;

  const answer = (accept: boolean) =>
    run(async () => {
      await api.request(`${path}/read`, {
        method: "PUT",
        body: { revision: view.revision, accept },
      });
      reload();
      found.reload();
      done(
        accept
          ? "Accepted. Agents read it from now on."
          : "Thrown away. The gap is open again.",
      );
      if (!accept) open({});
    });

  const to = (link: PageLink) => {
    if (link.kind === "page") return open({ page: link.id });
    const [number] = link.title.split(" ", 1);
    go(`/${link.kind === "idea" ? "ideas" : "tickets"}/${number}`);
  };

  return (
    <>
      <Way known={known} folder={line.folder} name={line.title} />
      <PageHead
        title={line.title}
        {...(edited && { text: edited })}
        actions={
          <div className={styles.buttons}>
            <Flag {...stateFlag(line)} />
            {line.kind === "map" && may(me, "apps", "on") && (
              <Button onClick={() => go(`/first-map?app=${appId}`)}>
                Read the code again
              </Button>
            )}
            {line.kind === "document" && idea && (
              <Button onClick={() => to(idea)}>Open the idea</Button>
            )}
          </div>
        }
      />
      <div className={styles.beside}>
        <div className={styles.text}>
          {found.error && !connection.title && (
            <PageState
              kind="view_only"
              title="Not up to date"
              text={found.error}
              action={<Button onClick={found.reload}>Try again</Button>}
            />
          )}
          {line.state === "in_review" && line.kind === "written" && (
            <div className={styles.notice}>
              <p>
                {decides
                  ? "An agent wrote this from the code. Read it first: no agent uses it before your yes."
                  : "An agent wrote this from the code. No agent uses it before somebody accepts it."}
              </p>
              {decides && (
                <div className={styles.buttons}>
                  <Button
                    disabled={wait || busy}
                    onClick={() =>
                      ask({
                        title: "Throw this draft away?",
                        text: "The gap is open again, and somebody else can write the page.",
                        confirmLabel: "Throw away",
                        danger: true,
                        run: () => answer(false),
                      })
                    }
                  >
                    Throw away
                  </Button>
                  <Button
                    variant="main"
                    busy={busy}
                    disabled={wait}
                    onClick={() => answer(true)}
                  >
                    Accept it
                  </Button>
                </div>
              )}
            </div>
          )}
          {line.state === "out_of_date" && (
            <div className={`${styles.notice} ${styles.old}`}>
              <p>
                {view.reviewDate
                  ? `Somebody wanted to look at this again until ${day(view.reviewDate)}. `
                  : ""}
                Agents are told that it may be out of date, and check it against
                the code.
              </p>
            </div>
          )}
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <Written text={view.text} />
          {line.kind !== "document" && (
            <Comments
              view={view}
              known={known}
              path={path}
              reload={found.reload}
            />
          )}
        </div>
        <div className={styles.about}>
          <Beside label="About this page">
            <BesideBlock heading="About this page">
              {!me.alone && line.ownerId && (
                <BesideRow
                  start={bare}
                  title="Owner"
                  end={nameOf(line.ownerId, people, me.person.id)}
                />
              )}
              <BesideRow
                start={bare}
                title="Folder"
                end={placeOf(tree.folders, line.folder)}
              />
              <BesideRow start={bare} title="Version" end={view.version} />
              {line.kind === "written" && (
                <BesideRow
                  start={bare}
                  title="Review by"
                  end={view.reviewDate ? day(view.reviewDate) : "No date"}
                />
              )}
            </BesideBlock>
            <BesideBlock
              heading="Used by agents"
              empty={
                uses.length ? undefined : "No agent was given it this month."
              }
              foot={
                uses.length > 0 && (
                  <p className={styles.note}>
                    {count(uses.length, "piece")} of work in the last 30 days
                  </p>
                )
              }
            >
              {uses.slice(0, 5).map((one) => (
                <BesideRow
                  key={`${one.itemId}${one.agent}`}
                  card
                  title={
                    <LinkButton
                      onClick={() =>
                        go(
                          `/${one.itemKind === "idea" ? "ideas" : "tickets"}/${one.number}`,
                        )
                      }
                    >
                      {one.number} · {one.title}
                    </LinkButton>
                  }
                  note={
                    <>
                      {agentsOf([one.agent]).replace("the ", "")} ·{" "}
                      <Time at={one.at} />
                    </>
                  }
                />
              ))}
            </BesideBlock>
            {versions.length > 0 && (
              <BesideBlock heading="History">
                {versions.toReversed().map((one) => (
                  <BesideRow
                    key={one.number}
                    start={<strong>v{one.number}</strong>}
                    title={
                      one.note ??
                      (one.number === 1 ? "First version" : "Changed")
                    }
                    note={
                      <>
                        {!me.alone && one.byId && (
                          <>{nameOf(one.byId, people, me.person.id)} · </>
                        )}
                        <Time at={one.at} />
                      </>
                    }
                  />
                ))}
              </BesideBlock>
            )}
            <BesideBlock
              heading="Linked from"
              empty={view.links.length ? undefined : "Nothing links here yet."}
            >
              {view.links.map((one) => (
                <BesideRow
                  key={one.id}
                  title={
                    <LinkButton onClick={() => to(one)}>{one.title}</LinkButton>
                  }
                />
              ))}
            </BesideBlock>
          </Beside>
        </div>
      </div>
    </>
  );
}

function Comments({
  view,
  known: { people, appId },
  path,
  reload,
}: {
  view: PageView;
  known: Known;
  path: string;
  reload: () => void;
}) {
  const { me, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const text = useDraft(
    me.person.id,
    `page-comment/${appId}/${view.line.id}`,
    "",
  );
  const wait = connection.wait;
  const send = () =>
    run(async () => {
      await api.request(`${path}/comments`, {
        method: "POST",
        body: { text: text.value.trim() },
      });
      text.clear();
      reload();
    });
  return (
    <section className={styles.comments} aria-labelledby="comments">
      <h2 id="comments" className={styles.heading}>
        Comments
      </h2>
      {view.comments.map((one) => {
        const name = nameOf(one.personId, people, me.person.id);
        return (
          <article key={one.id} className={styles.comment}>
            <span aria-hidden="true">
              <Avatar
                name={people.find((p) => p.id === one.personId)?.name ?? name}
              />
            </span>
            <div className={styles.words}>
              <p>
                <strong>{name}</strong>{" "}
                <span className={styles.note}>
                  <Time at={one.createdAt} />
                </span>
              </p>
              <p>{visible(one.text)}</p>
              {one.personId === me.person.id && (
                <div>
                  <LinkButton
                    disabled={!!wait || busy}
                    onClick={() =>
                      run(async () => {
                        await api.request(`${path}/comments/${one.id}`, {
                          method: "DELETE",
                        });
                        reload();
                        done("Your comment is deleted.");
                      })
                    }
                  >
                    Delete
                  </LinkButton>
                </div>
              )}
            </div>
          </article>
        );
      })}
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (text.value.trim() && !wait) send();
        }}
      >
        <TextArea
          label="Comment"
          hideLabel
          maxLength={5000}
          placeholder={
            me.alone ||
            view.line.kind === "screens" ||
            view.line.kind === "agreement"
              ? "Write a comment"
              : "Write a comment. The owner of the page hears about it"
          }
          value={text.value}
          onChange={(event) => text.change(event.target.value)}
        />
        {refused && (
          <p className={styles.refused} role="alert">
            Not sent. {refused}
          </p>
        )}
        <div className={styles.buttons}>
          <Button
            type="submit"
            busy={busy}
            disabled={!text.value.trim() || !!wait}
          >
            Comment
          </Button>
          {wait && <span className={styles.note}>{wait}</span>}
        </div>
      </form>
    </section>
  );
}
