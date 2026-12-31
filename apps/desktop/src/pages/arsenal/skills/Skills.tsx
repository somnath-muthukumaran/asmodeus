// The skill library of an app: written ways of working that its agents follow.
import type { AiTeam, SkillLine } from "@asmodeus/contracts";
import {
  Button,
  Flag,
  Icon,
  PageHead,
  PageState,
  RowList,
  SearchField,
  Share,
  ViewSwitch,
} from "@asmodeus/ui";
import { type ReactNode, useState } from "react";
import { whoCan } from "../../../app/words.ts";
import { useLoaded } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import styles from "../agents/AiTeam.module.css";
import { OneApp } from "../OneApp.tsx";
import { NewSkill } from "./NewSkill.tsx";
import { SkillView } from "./SkillView.tsx";
import {
  agentNames,
  filtered,
  mayChange,
  sourceName,
  stateFlag,
} from "./words.ts";

const title = "Skill library";
const about =
  "A skill is a written way of working that an agent follows. “Right first time” says how often work with it passed its checks at the first try.";

export function Skills() {
  return (
    <OneApp
      title={title}
      about={about}
      each="Each app has its own skills beside those that are built in."
      none={{
        title: "The built-in skills are ready",
        text: "When there is an app, you see here what its agents follow, and add skills of your own.",
      }}
    >
      {(id, pick) => <OfApp key={id} id={id} pick={pick} />}
    </OneApp>
  );
}

function OfApp({ id, pick }: { id: string; pick: ReactNode }) {
  const { address, go, back } = useParts();
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const skills = useLoaded<SkillLine[]>(`/apps/${id}/skills`, [
    "app",
    "skill",
    "agent",
  ]);
  const team = useLoaded<AiTeam>(`/apps/${id}/ai-team`, ["agent"]);
  const to = (next: Record<string, string>) =>
    go(`/skills?${new URLSearchParams(next)}`);
  const library = { onClick: () => to({}), label: title };

  const wanted = params.get("skill");
  if (wanted) {
    return (
      <SkillView
        key={wanted}
        appId={id}
        skill={wanted}
        team={team.data?.agents ?? []}
        reloadTeam={team.reload}
        back={library}
        onCopy={() => to({ new: "1", copy: wanted })}
        onGone={() => {
          skills.reload();
          to({});
        }}
      />
    );
  }
  if (params.has("new")) {
    return (
      <NewSkill
        appId={id}
        skills={skills.data ?? []}
        copy={params.get("copy") ?? undefined}
        back={library}
        onMade={(skill) => {
          skills.reload();
          to({ skill });
        }}
      />
    );
  }
  return (
    <div className={styles.page}>
      <PageHead
        title={title}
        text={about}
        {...(back && back.label !== title && { back })}
        actions={pick}
      />
      <Library
        skills={skills.data}
        error={skills.error}
        onRetry={skills.reload}
        agents={(keys) => agentNames(keys, team.data?.agents ?? [])}
        onOpen={(skill) => to({ skill })}
        onNew={() => to({ new: "1" })}
      />
    </div>
  );
}

function Library({
  skills,
  error,
  onRetry,
  agents,
  onOpen,
  onNew,
}: {
  skills: SkillLine[] | undefined;
  error: string | undefined;
  onRetry: () => void;
  agents: (keys: string[]) => string[];
  onOpen: (key: string) => void;
  onNew: () => void;
}) {
  const { me } = useParts();
  const [find, setFind] = useState("");
  const [source, setSource] = useState("all");
  const [sort, setSort] = useState("name");
  if (!skills) {
    return error ? (
      <PageState
        kind="error"
        title="The skills do not load"
        text={error}
        action={<Button onClick={onRetry}>Try again</Button>}
      />
    ) : (
      <PageState kind="loading" title="Loading the skills" />
    );
  }
  const found = filtered(skills, { find, source, sort });
  return (
    <div className={styles.scroll}>
      <div className={styles.library}>
        <div className={styles.head}>
          <div className={styles.buttons}>
            <SearchField
              label="Search skills"
              placeholder="Search skills"
              value={find}
              onValueChange={setFind}
            />
            <ViewSwitch
              label="Source"
              options={[
                { value: "all", label: "All" },
                { value: "built_in", label: "Built in" },
                { value: "own", label: "This app" },
              ]}
              value={source}
              onValueChange={setSource}
            />
            <ViewSwitch
              label="Order"
              options={[
                { value: "name", label: "A to Z" },
                { value: "lowest", label: "Lowest first" },
              ]}
              value={sort}
              onValueChange={setSort}
            />
          </div>
          {mayChange(me) ? (
            <Button onClick={onNew}>
              <Icon name="plus" />
              New skill
            </Button>
          ) : (
            <span className={styles.note}>
              Can change skills: {whoCan(me.access, "skills", "edit")}
            </span>
          )}
        </div>
        <div className={styles.shared}>
          <div className={styles.intro}>
            <span className={styles.named}>
              <strong>Task briefing</strong>{" "}
              <Flag tone="neutral" word="Shared" />
            </span>
            <span className={styles.note}>
              Prepared by the app for every task. Every agent receives it.
            </span>
          </div>
          <span className={styles.note}>Every agent · every task</span>
        </div>
        <ListState
          total={found.length}
          empty={{
            title: "No skills match",
            text: "Try another word or source.",
          }}
        >
          <RowList
            label="Skills"
            titleHeader="Skill"
            columns={[
              { header: "Source", width: "5rem" },
              { header: "Agents", width: "9rem" },
              { header: "Uses", width: "3rem", align: "end" },
              { header: "Right first time", width: "7rem", align: "end" },
            ]}
            groups={[
              {
                id: "all",
                rows: found.map((one) => ({
                  id: one.key,
                  title: one.name,
                  note: one.about,
                  ...(one.state !== "in_use" && { flags: [stateFlag(one)] }),
                  cells: [
                    sourceName(one.source),
                    agents(one.agents).join(", ") || "None",
                    one.uses,
                    one.rightFirst === undefined ? (
                      <span title="Shows after 10 pieces of work that have ended">
                        –
                      </span>
                    ) : (
                      <Share value={one.rightFirst / 100} />
                    ),
                  ],
                })),
              },
            ]}
            onOpen={onOpen}
          />
        </ListState>
      </div>
    </div>
  );
}
