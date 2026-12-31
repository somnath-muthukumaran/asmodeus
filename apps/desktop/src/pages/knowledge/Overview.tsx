// How good the pages are, and what agents looked for and did not find.
import {
  type KnowledgeGapLine,
  type KnowledgeTree,
  may,
  type PageLine,
} from "@asmodeus/contracts";
import {
  BesideRow,
  Button,
  Figures,
  Flag,
  LinkButton,
  PageHead,
  type PageHeadProps,
  PickMenu,
} from "@asmodeus/ui";
import { whoCan } from "../../app/words.ts";
import { useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { nameOf } from "../../parts/decision/state.ts";
import { Time } from "../../parts/time.tsx";
import { useRun } from "../home/useRun.ts";
import styles from "./Knowledge.module.css";
import type { Known } from "./Knowledge.tsx";
import { placeOf, searched, stateFlag } from "./words.ts";

const latest = 5;

export function Overview({
  known,
  before,
  onLook,
}: {
  known: Known;
  before: Pick<PageHeadProps, "back">;
  /** Shows only what needs a look in the tree. */
  onLook: () => void;
}) {
  const { me } = useParts();
  const { tree, people } = known;
  const edit = may(me, "knowledge", "edit");
  const having = (state: PageLine["state"]) =>
    tree.pages.filter((one) => one.state === state).length;
  const mine = tree.pages.filter(
    (one) =>
      one.kind === "written" &&
      ["in_review", "out_of_date", "imported"].includes(one.state) &&
      (edit || one.ownerId === me.person.id),
  );
  const changed = tree.pages
    .filter((one) => one.changedAt)
    .toSorted(
      (a, b) => Date.parse(b.changedAt ?? "") - Date.parse(a.changedAt ?? ""),
    )
    .slice(0, latest);
  const figure = (
    n: number,
    text: string,
    note: string,
    tone: "warn" | "bad",
  ) =>
    ({
      value: `${n}`,
      text,
      note,
      tone: n ? tone : undefined,
      ...(n && { onClick: onLook }),
    }) as const;
  return (
    <>
      <PageHead
        title="What agents and people know"
        text="Agents read these pages before they work. If a page is missing or old, they guess."
        {...before}
      />
      <div className={styles.scroll}>
        <div className={styles.content}>
          <Figures
            label="The pages now"
            figures={[
              figure(
                having("in_review"),
                "Need review",
                "Drafts that wait for a yes",
                "bad",
              ),
              figure(
                having("out_of_date"),
                "Out of date",
                "The day of the next check has passed",
                "warn",
              ),
              {
                value: `${tree.gaps.length}`,
                text: "Open gaps",
                note: "Agents searched and found nothing",
                tone: tree.gaps.length ? "bad" : undefined,
              },
              figure(
                having("imported"),
                "Imported",
                "Nobody has accepted it yet",
                "warn",
              ),
            ]}
          />
          <section className={styles.part} aria-labelledby="gaps">
            <h2 id="gaps" className={styles.heading}>
              Agents looked for this and found nothing
            </h2>
            {tree.gaps.length ? (
              <ul className={styles.cards}>
                {tree.gaps.map((gap) => (
                  <Gap key={gap.id} gap={gap} known={known} />
                ))}
              </ul>
            ) : (
              <p className={styles.note}>
                No gaps in the last 30 days. Every search an agent made found
                something.
              </p>
            )}
            {!!tree.gaps.length && !edit && (
              <p className={styles.note}>
                {whoCan(me.access, "knowledge", "edit")} can dismiss them, or
                ask somebody to write the page.
              </p>
            )}
          </section>
          <div className={styles.lists}>
            <Lines
              id="review"
              heading="Needs your review"
              pages={mine}
              none="Nothing waits for you."
              known={known}
              line={(one) => placeOf(tree.folders, one.folder)}
              flags
            />
            <Lines
              id="changed"
              heading="Recently changed"
              pages={changed}
              none="No page was changed yet."
              known={known}
              line={(one) => (
                <>
                  {placeOf(tree.folders, one.folder)}
                  {!me.alone &&
                    one.changedById &&
                    ` · ${nameOf(one.changedById, people, me.person.id)}`}
                  {one.changedAt && (
                    <>
                      {" · "}
                      <Time at={one.changedAt} />
                    </>
                  )}
                </>
              )}
            />
          </div>
        </div>
      </div>
    </>
  );
}

function Lines({
  id,
  heading,
  pages,
  none,
  known,
  line,
  flags = false,
}: {
  id: string;
  heading: string;
  pages: PageLine[];
  none: string;
  known: Known;
  line: (page: PageLine) => React.ReactNode;
  flags?: boolean;
}) {
  return (
    <section className={styles.part} aria-labelledby={id}>
      <h2 id={id} className={styles.heading}>
        {heading}
      </h2>
      {pages.length ? (
        <ul className={styles.cards}>
          {pages.map((one) => (
            <BesideRow
              key={one.id}
              card
              title={
                <LinkButton onClick={() => known.open({ page: one.id })}>
                  {one.title}
                </LinkButton>
              }
              note={line(one)}
              end={flags && <Flag {...stateFlag(one)} />}
            />
          ))}
        </ul>
      ) : (
        <p className={styles.note}>{none}</p>
      )}
    </section>
  );
}

function Gap({ gap, known }: { gap: KnowledgeGapLine; known: Known }) {
  const { me, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const { appId, tree, people, reload } = known;
  const edit = may(me, "knowledge", "edit");
  const mine = gap.assignedId === me.person.id;
  const wait = !!connection.wait;
  const path = `/apps/${appId}/knowledge/gaps/${gap.id}`;
  const change = async (body: object) => {
    await api.request<KnowledgeTree>(path, {
      method: "PUT",
      body: { revision: gap.revision, ...body },
    });
    reload();
  };
  const line = [
    searched(gap),
    `belongs in ${placeOf(tree.folders, gap.folder)}`,
    !me.alone &&
      gap.assignedId &&
      (mine
        ? "you write it"
        : `${nameOf(gap.assignedId, people, me.person.id)} writes it`),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className={styles.card} aria-label={gap.title}>
      <div className={styles.words}>
        <strong>“{gap.title}”</strong>
        <span className={styles.note}>{line}</span>
        {gap.failed && !gap.writing && (
          <span className={styles.refused}>No page came: {gap.failed}</span>
        )}
        {refused && (
          <span className={styles.refused} role="alert">
            {refused}
          </span>
        )}
      </div>
      <div className={styles.buttons}>
        {edit && !gap.writing && (
          <Button
            variant="quiet"
            disabled={wait || busy}
            onClick={() =>
              run(async () => {
                await change({ dismissed: true });
                done(
                  `Dismissed. Agents still look in the code for “${gap.title}”.`,
                  () => change({ dismissed: false }),
                );
              })
            }
          >
            Dismiss
          </Button>
        )}
        {edit && !me.alone && !gap.writing && (
          <PickMenu
            title="Who writes this page?"
            filterLabel="Find a person"
            value={gap.assignedId}
            options={people
              .filter(
                (one) =>
                  one.status === "active" &&
                  may(
                    { alone: false, access: me.access, person: one },
                    "knowledge",
                    "view",
                  ),
              )
              .map((one) => ({
                value: one.id,
                label: one.id === me.person.id ? `${one.name} (you)` : one.name,
              }))}
            onPick={(assignedId) =>
              run(async () => {
                await change({ assignedId });
                done(
                  assignedId === me.person.id
                    ? "You write this page."
                    : `${nameOf(assignedId, people, me.person.id)} is asked to write it.`,
                );
              })
            }
            trigger={
              <Button disabled={wait || busy}>
                {gap.assignedId ? "Ask somebody else" : "Assign"}
              </Button>
            }
          />
        )}
        {gap.writing ? (
          <Button busy>Drafting</Button>
        ) : (
          (edit || mine) && (
            <Button
              busy={busy}
              disabled={wait}
              onClick={() =>
                run(async () => {
                  await api.request(`${path}/draft`, { method: "POST" });
                  reload();
                  done(
                    "An agent reads the code and writes it. The draft then waits here for a yes.",
                  );
                })
              }
            >
              {gap.failed ? "Try again" : "Draft it with an agent"}
            </Button>
          )
        )}
      </div>
    </li>
  );
}
