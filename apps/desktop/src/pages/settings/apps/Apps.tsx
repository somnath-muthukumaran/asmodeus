// The apps of the organisation. Which one is open stands in the address.
import { type AppDetails, may, type PersonShort } from "@asmodeus/contracts";
import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  Flag,
  Icon,
  lettersOf,
  Mark,
  PageHead,
  PageState,
  RowList,
} from "@asmodeus/ui";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { useStrategies } from "../../../parts/strategies.ts";
import { when } from "../../../parts/time.tsx";
import { listed } from "../../new-app/words.ts";
import styles from "../Settings.module.css";
import { AddCode } from "./AddCode.tsx";
import { AppPage } from "./AppPage.tsx";
import { page, useAppDetails } from "./useApp.ts";
import { codeOf, docsOf, namesOf } from "./words.ts";

export function Apps() {
  const { me, address, go, back } = useParts();
  const { connection } = useSession();
  const { data, error, reload } = useAppDetails();
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const { at } = useStrategies();
  const here = useApps().app;
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const edits = may(me, "settings", "edit");
  const to = (next: Record<string, string>, replace = false) => {
    const query = new URLSearchParams(next).toString();
    go(query ? `${page}?${query}` : page, replace);
  };

  const opened = params.get("open");
  if (opened && data) {
    const one = data.find(({ app }) => app.id === opened);
    if (!one) {
      return (
        <>
          <PageHead title="Apps" {...(back && { back })} />
          <PageState
            kind="error"
            title="This app does not exist."
            action={<Button onClick={() => to({}, true)}>All apps</Button>}
          />
        </>
      );
    }
    const shared = { one, all: data, reload };
    return params.has("add") && edits && !one.app.archived ? (
      <AddCode
        key={opened}
        {...shared}
        onBack={() => to({ open: opened }, true)}
      />
    ) : (
      <AppPage
        key={opened}
        {...shared}
        people={people}
        edits={edits}
        onBack={() => to({ show: opened })}
        onAdd={() => to({ open: opened, add: "1" })}
      />
    );
  }

  const strategyOf = ({ app }: AppDetails) =>
    at(app.strategy)?.strategy.name ?? app.strategy;
  const show = params.get("show");
  const shown = data?.find(({ app }) => app.id === show) ?? data?.[0];
  const now = new Date();
  return (
    <div className={styles.page}>
      <PageHead
        title="Apps"
        text={
          me.alone
            ? "Each app has its own repositories, docs and strategy."
            : "Each app has its own repositories, docs, people and strategy."
        }
        {...(back && { back })}
        actions={
          <Button variant="main" onClick={() => go("/new-app")}>
            <Icon name="plus" />
            {may(me, "apps", "on") ? "Add an app" : "Ask for an app"}
          </Button>
        }
      />
      <ListState
        loading={!data && !error}
        error={error}
        onRetry={reload}
        total={data?.length}
        empty={{
          title: "No apps yet",
          text: "An app is code that agents work on, with its own people and rules.",
        }}
        viewOnly={edits ? undefined : "settings"}
        offline={connection.state !== "online"}
      >
        {data && (
          <div className={styles.split}>
            <div className={styles.main}>
              <RowList
                label="Apps"
                titleHeader="App"
                columns={[
                  { header: "Strategy", width: "8rem" },
                  ...(me.alone
                    ? []
                    : [
                        {
                          header: "People",
                          width: "4.5rem",
                          align: "end" as const,
                        },
                      ]),
                  { header: "Last active", width: "7rem" },
                ]}
                current={shown?.app.id}
                onOpen={(id) => to({ show: id }, true)}
                groups={[
                  {
                    id: "all",
                    rows: data.map((one) => ({
                      id: one.app.id,
                      title: one.app.name,
                      lead: (
                        <Mark size="large" text={lettersOf(one.app.name)} />
                      ),
                      note: codeOf(one),
                      flags: [
                        ...(here?.id === one.app.id
                          ? [{ tone: "neutral" as const, word: "You are here" }]
                          : []),
                        ...(one.app.archived
                          ? [{ tone: "neutral" as const, word: "Archived" }]
                          : []),
                      ],
                      cells: [
                        strategyOf(one),
                        ...(me.alone ? [] : [String(one.app.peopleIds.length)]),
                        when(new Date(one.lastActiveAt), now),
                      ],
                    })),
                  },
                ]}
              />
            </div>
            {shown && (
              <Beside label={`Preview of ${shown.app.name}`}>
                <div className={styles.intro}>
                  <h2 className={styles.name}>{shown.app.name}</h2>
                  {shown.app.archived && (
                    <span className={styles.flags}>
                      <Flag tone="neutral" word="Archived" />
                    </span>
                  )}
                  <p className={styles.text}>{namesOf(shown)}</p>
                </div>
                <Button onClick={() => to({ open: shown.app.id })}>
                  Open {shown.app.name}
                </Button>
                <BesideBlock heading="About it">
                  <BesideRow title="Strategy" note={strategyOf(shown)} />
                  <BesideRow
                    title="Branch"
                    note={
                      listed([
                        ...new Set(
                          shown.repositories.map((one) => one.mainBranch),
                        ),
                      ]) || "None yet"
                    }
                  />
                  <BesideRow title="Docs" note={docsOf(shown)} />
                  <BesideRow
                    title="Last active"
                    note={when(new Date(shown.lastActiveAt), now)}
                  />
                </BesideBlock>
                {!me.alone && (
                  <section className={styles.part}>
                    <h2 className={styles.heading}>People</h2>
                    <span className={styles.flags}>
                      {people
                        .filter((one) => shown.app.peopleIds.includes(one.id))
                        .map((one) => (
                          <Avatar key={one.id} name={one.name} />
                        ))}
                    </span>
                  </section>
                )}
              </Beside>
            )}
          </div>
        )}
      </ListState>
    </div>
  );
}
