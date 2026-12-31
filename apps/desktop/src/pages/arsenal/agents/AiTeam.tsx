// What each agent of an app uses. All changes are collected here and hold for
// new tasks once they are saved. The server asks for the right of each part.
import {
  type AiTeamChange,
  may,
  type AiTeam as Team,
  type TeamPrice,
} from "@asmodeus/contracts";
import {
  Button,
  Icon,
  PageHead,
  PageState,
  PickMenu,
  RowList,
  SaveBar,
  ViewSwitch,
} from "@asmodeus/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { range } from "../../../parts/decision/money.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { ToHome } from "../../home/first-day/Empty.tsx";
import { useRun } from "../../home/useRun.ts";
import { NewAgent } from "../instructions/NewAgent.tsx";
import { AgentPage, BuiltIn } from "./AgentPage.tsx";
import styles from "./AiTeam.module.css";
import { Models } from "./Models.tsx";
import {
  baseOf,
  changeOf,
  changesEffort,
  countOf,
  type Draft,
  effortName,
  full,
  groups,
  isAdded,
  isChanged,
  mayText,
  nothing,
  onto,
  sizeName,
} from "./words.ts";

const title = "AI team";
const about =
  "Six agents do the work, and Asmodeus talks to you. When there is much to do, several copies of one agent work at the same time.";

export function AiTeam() {
  const { back } = useParts();
  const { apps, app, open } = useApps();
  const shown = app ?? (apps.length === 1 ? apps[0] : undefined);
  const pick = apps.length > 1 && (
    <PickMenu
      title="App"
      options={apps.map(({ id, name }) => ({ value: id, label: name }))}
      value={shown?.id}
      onPick={open}
      trigger={
        <Button aria-label={`App: ${shown?.name ?? "choose"}`}>
          {shown?.name ?? "Choose an app"}
          <Icon name="chevron" />
        </Button>
      }
    />
  );
  if (shown) return <OfApp key={shown.id} id={shown.id} pick={pick} />;
  return (
    <div className={styles.page}>
      <PageHead title={title} text={about} {...(back && { back })} />
      <ListState
        total={0}
        empty={
          apps.length
            ? {
                title: "Which app is it about?",
                text: "Each app sets up its own agents.",
                action: pick,
              }
            : {
                title: "Every agent uses the setup that is built in",
                text: "When there is an app, you can change here how its agents work. Keep it as it is for the first ideas.",
                action: <ToHome />,
              }
        }
      >
        {null}
      </ListState>
    </div>
  );
}

/** "Per ticket: $4 to $6", and with changes what it was before. */
const priceText = ({ now, after, notKnown }: TeamPrice, pending: boolean) => {
  const [was, will] = [now, after].map((one) => range(one.low, one.high));
  const text = pending && was !== will ? `${was} → ${will}` : will;
  return `${text}${notKnown ? ", price not known for a model" : ""}`;
};

function OfApp({ id, pick }: { id: string; pick: ReactNode }) {
  const { me, address, go, back, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const path = `/apps/${id}/ai-team`;
  const { data: team, error, reload } = useLoaded<Team>(path, ["app", "agent"]);
  const draft = useDraft<Draft>(me.person.id, `arsenal/${id}`, nothing);
  const [only, setOnly] = useState("all");
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const wait = connection.wait;
  // A copy holds the instructions, so whoever makes one can read them.
  const mayMake = may(me, "instr", "view");

  const to = (next: Record<string, string>) =>
    go(`/arsenal?${new URLSearchParams(next)}`, true);
  const views = [
    { value: "agents", label: "Agents" },
    ...(team?.models
      ? [
          { value: "models", label: "Models" },
          { value: "table", label: "All in one table" },
        ]
      : []),
  ];
  const wanted = params.get("view") ?? "agents";
  const view = views.some((one) => one.value === wanted) ? wanted : "agents";
  const wantedAgent = params.get("agent") ?? "builder";

  const count = countOf(draft.value);
  const change = JSON.stringify(changeOf(draft.value));
  const priced = !!team?.price;
  const [price, setPrice] = useState<TeamPrice>();
  useEffect(() => {
    setPrice(undefined);
    if (!count || !priced || wait) return;
    let latest = true;
    // One question for several quick changes.
    const later = setTimeout(() => {
      api
        .request<TeamPrice>(`${path}/price`, {
          method: "POST",
          body: JSON.parse(change) as AiTeamChange,
        })
        .then(
          (now) => latest && setPrice(now),
          () => undefined,
        );
    }, 200);
    return () => {
      latest = false;
      clearTimeout(later);
    };
  }, [api, path, change, count, priced, wait]);

  const put = async (body: AiTeamChange) => {
    const now = await api.request<Team>(path, { method: "PUT", body });
    reload();
    return now;
  };
  const save = async () => {
    await put(changeOf(draft.value));
    draft.clear();
    done("Saved. New tasks use it. Tasks that run keep what they have.");
  };

  const setupOf = (key: string) =>
    draft.value.agents[key]?.setup ??
    team?.agents.find((one) => one.key === key)?.setup ??
    {};
  const lineOf = (key: string) => {
    const agent = team?.agents.find((one) => one.key === key);
    if (!agent) return "";
    const { size, effort } = full(baseOf(agent), setupOf(key));
    return team?.models ? `${sizeName(size)} · ${effortName(effort)}` : "";
  };

  const list = () => {
    if (!team) return [];
    const row = (key: string) => {
      const agent = team.agents.find((one) => one.key === key);
      if (!agent) return [];
      const changed =
        !!agent.usualInstructions || isChanged(baseOf(agent), setupOf(key));
      if (only === "changed" && !changed) return [];
      return [
        {
          id: key,
          title: agent.name,
          note: lineOf(key),
          flags: [
            ...(agent.state === "off"
              ? [{ tone: "neutral" as const, word: "Off" }]
              : []),
            ...(isAdded(agent)
              ? []
              : [
                  agent.askedAt && agent.byId !== me.person.id
                    ? { tone: "you" as const, word: "Asks to be added" }
                    : { tone: "neutral" as const, word: "Draft" },
                ]),
            ...(draft.value.agents[key]
              ? [{ tone: "warn" as const, word: "Not saved" }]
              : changed
                ? [{ tone: "info" as const, word: "Changed" }]
                : []),
          ],
        },
      ];
    };
    const own = team.agents.filter((one) => one.copyOf).map((one) => one.key);
    return [
      ...groups,
      ...(own.length ? [{ name: "Your agents", agents: own }] : []),
    ]
      .map(({ name, agents }) => ({
        id: name,
        title: name,
        tone: "quiet" as const,
        rows: agents.flatMap(row),
      }))
      .concat(
        only === "changed"
          ? []
          : [
              {
                id: "Always there",
                title: "Always there",
                tone: "quiet" as const,
                rows: [
                  {
                    id: "asmodeus",
                    title: "Asmodeus",
                    note: team.models ? sizeName("small") : "",
                    flags: [],
                  },
                ],
              },
            ],
      )
      .filter((group) => group.rows.length);
  };

  const content = () => {
    if (!team) return null;
    if (view === "models") {
      return <Models team={team} draft={draft.value} onChange={draft.change} />;
    }
    if (view === "table") {
      return (
        <div className={styles.content}>
          <RowList
            label="All agents"
            titleHeader="Agent"
            columns={[
              { header: "Model", width: "10rem" },
              { header: "Effort", width: "5rem" },
              ...(me.alone || team.agents[0]?.versions
                ? [
                    { header: "Skills", width: "4rem", align: "end" as const },
                    { header: "Tools", width: "4rem", align: "end" as const },
                  ]
                : []),
            ]}
            groups={[
              {
                id: "all",
                rows: team.agents.filter(isAdded).map((agent) => {
                  const now = full(baseOf(agent), setupOf(agent.key));
                  return {
                    id: agent.key,
                    title: agent.name,
                    ...(isChanged(baseOf(agent), setupOf(agent.key)) && {
                      flags: [{ tone: "info" as const, word: "Changed" }],
                    }),
                    cells: [
                      sizeName(now.size),
                      effortName(now.effort),
                      now.skills.length,
                      // Git is always there.
                      now.tools.filter((tool) => !team.toolsOff.includes(tool))
                        .length + 1,
                    ],
                  };
                }),
              },
            ]}
            onOpen={(agent) => to({ agent })}
          />
        </div>
      );
    }
    if (params.has("new") && mayMake) {
      return (
        <NewAgent
          appId={id}
          onCancel={() => to({})}
          onMade={(agent) => {
            reload();
            to({ agent, tab: "instructions" });
          }}
        />
      );
    }
    const agent =
      team.agents.find((one) => one.key === wantedAgent) ?? team.agents[0];
    if (wantedAgent === "asmodeus" || !agent) {
      return <BuiltIn models={!!team.models} />;
    }
    return (
      <AgentPage
        key={agent.key}
        appId={id}
        team={team}
        agent={agent}
        draft={draft.value}
        onChange={draft.change}
        tab={params.get("tab") ?? "setup"}
        onTab={(tab) => to({ agent: agent.key, tab })}
        busy={busy}
        run={run}
        put={async (body) => {
          const now = await put(body);
          draft.change(onto(draft.value, now, agent.key));
          return now;
        }}
        reload={reload}
        onGone={() => {
          reload();
          to({});
        }}
      />
    );
  };

  const fixed = mayText(me);
  const estimate = price ?? team?.price;
  const body = team && (
    <div className={styles.split}>
      {/* The table is a list of its own. */}
      {view !== "table" && (
        <nav className={styles.list} aria-label="Agents">
          {mayMake && (
            <Button onClick={() => to({ new: "1" })}>
              <Icon name="plus" />
              New agent
            </Button>
          )}
          <ViewSwitch
            label="Show"
            options={[
              { value: "all", label: "All" },
              { value: "changed", label: "Changed" },
            ]}
            value={only}
            onValueChange={setOnly}
          />
          <RowList
            label="Agents"
            groups={list()}
            current={
              view === "agents" && !params.has("new") ? wantedAgent : undefined
            }
            onOpen={(agent) => to({ agent })}
            empty="Nothing differs from what is built in."
          />
        </nav>
      )}
      <div className={styles.main}>
        {(views.length > 1 || estimate) && (
          <div className={styles.bar}>
            {views.length > 1 ? (
              <ViewSwitch
                label="Layout"
                options={views}
                value={view}
                onValueChange={(next) => to({ view: next })}
              />
            ) : (
              <span />
            )}
            {estimate && (
              <p className={styles.price}>
                A normal ticket will probably cost{" "}
                {priceText(estimate, count > 0)}.
              </p>
            )}
          </div>
        )}
        <div
          key={params.has("new") ? "new" : wantedAgent}
          className={styles.scroll}
        >
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          {content()}
        </div>
      </div>
    </div>
  );

  return (
    <div className={styles.page}>
      <PageHead
        title={title}
        text={about}
        {...(back && { back })}
        actions={pick}
      />
      <ListState
        loading={!team && !error}
        error={error}
        onRetry={reload}
        total={team && 1}
        empty={{ title: "No agents" }}
        offline={connection.state !== "online"}
      >
        {fixed ? (
          <PageState kind="view_only" text={fixed}>
            {body}
          </PageState>
        ) : (
          body
        )}
      </ListState>
      {count > 0 && (
        <SaveBar
          title={
            count === 1 ? "1 change not saved" : `${count} changes not saved`
          }
          text={
            wait
              ? `Not saved yet. ${wait}. Your changes are kept.`
              : price
                ? `A normal ticket: ${priceText(price, true)}${changesEffort(draft.value, team) ? ", without the change of effort" : ""}. New tasks use it after you save.`
                : "New tasks use it after you save."
          }
        >
          <Button
            disabled={busy}
            onClick={() => {
              draft.clear();
              done("The changes are thrown away.");
            }}
          >
            Discard
          </Button>
          <Button
            variant="main"
            busy={busy}
            disabled={!!wait}
            onClick={() => run(save)}
          >
            Save changes
          </Button>
        </SaveBar>
      )}
    </div>
  );
}
