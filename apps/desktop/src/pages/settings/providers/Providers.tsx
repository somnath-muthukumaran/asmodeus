// Which coding tools and models the organisation allows. Which one is open, and
// which of its tabs, stands in the address.
import { may, providerDefaults } from "@asmodeus/contracts";
import {
  Button,
  Icon,
  Mark,
  Menu,
  PageHead,
  PageState,
  RowList,
} from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { toolLetters } from "../../../parts/tools/ToolRow.tsx";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import { AddProfile } from "./AddProfile.tsx";
import { Detail } from "./Detail.tsx";
import { Preview } from "./Preview.tsx";
import { Profile } from "./Profile.tsx";
import { useProviders } from "./useProviders.ts";
import {
  agentsOf,
  allowedModels,
  connectionOf,
  connections,
  page,
  people,
  placeIn,
  profilesOf,
} from "./words.ts";

export function Providers() {
  const { me, address, go, done, back } = useParts();
  const { connection } = useSession();
  const { data, error, reload, busy, refused, run, change } = useProviders();
  const [adding, setAdding] = useState<string>();
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const edits = may(me, "settings", "edit");
  const wait = connection.wait;
  const to = (next: Record<string, string>, replace = false) => {
    const query = new URLSearchParams(next).toString();
    go(query ? `${page}?${query}` : page, replace);
  };

  const profiles = data ? profilesOf(data.rules) : [];
  const opened = params.get("open");
  if (opened && data) {
    const row = data.providers.find((one) => one.key === opened);
    const profile = profiles.find((one) => one.key === opened);
    const shared = {
      list: data,
      edits,
      busy,
      refused,
      run,
      change,
      onBack: () => to({ show: opened }),
    };
    if (row) {
      return (
        <Detail
          key={row.key}
          {...shared}
          row={row}
          reload={reload}
          tab={params.get("tab") ?? "connection"}
          onTab={(tab) => to({ open: row.key, tab }, true)}
        />
      );
    }
    if (profile) {
      return <Profile key={profile.key} {...shared} profile={profile} />;
    }
    return (
      <>
        <PageHead title="Providers" {...(back && { back })} />
        <PageState
          kind="error"
          title="This provider does not exist any more."
          action={<Button onClick={() => to({}, true)}>All providers</Button>}
        />
      </>
    );
  }

  const mine = data?.people.find((one) => one.id === me.person.id);
  const show = params.get("show");
  const shown =
    data?.providers.find((one) => one.key === show) ?? data?.providers[0];
  return (
    <div className={styles.page}>
      <PageHead
        title="Providers"
        text={`${me.alone ? "The AI services you use. You sign in with your own account." : "The AI services your team uses. Everyone signs in with their own account."} Here you choose which ones are allowed. The settings as they are now are fine for most teams.`}
        {...(back && { back })}
        actions={
          edits &&
          data && (
            <Menu
              align="end"
              trigger={
                <Button disabled={!!wait} title={wait}>
                  <Icon name="plus" />
                  Add a provider
                </Button>
              }
              items={providerDefaults.providers.map(({ key, name }) => ({
                group: "A profile of",
                label: name,
                note: "Its own account or endpoint, such as a work account",
                onSelect: () => setAdding(key),
              }))}
            />
          )
        }
      />
      <ListState
        loading={!data && !error}
        error={error}
        onRetry={reload}
        total={data?.providers.length}
        empty={{ title: "No providers" }}
        viewOnly={edits ? undefined : "settings"}
        offline={connection.state !== "online"}
      >
        {data && (
          <div className={styles.split}>
            <div className={styles.main}>
              <RowList
                label="Providers"
                titleHeader="Provider"
                columns={[
                  ...(me.alone
                    ? []
                    : [
                        {
                          header: "People",
                          width: "4.5rem",
                          align: "end" as const,
                        },
                      ]),
                  { header: "Models", width: "6rem", align: "end" },
                  { header: "Agents", width: "4.5rem", align: "end" },
                  { header: "Order", width: "4rem", align: "end" },
                ]}
                current={shown?.key}
                onOpen={(key) =>
                  profiles.some((one) => one.key === key)
                    ? to({ open: key })
                    : to({ show: key }, true)
                }
                groups={[
                  {
                    id: "all",
                    rows: [
                      ...data.providers.map((row) => ({
                        id: row.key,
                        title: providerName(row.key),
                        lead: <Mark size="large" text={toolLetters(row.key)} />,
                        note: `You: ${connections[connectionOf(mine, row.key)].word}`,
                        flags: row.off
                          ? [{ tone: "neutral" as const, word: "Off" }]
                          : [],
                        cells: [
                          ...(me.alone
                            ? []
                            : [people(row.connected, data.people.length)]),
                          row.models.length
                            ? people(
                                allowedModels(row).length,
                                row.models.length,
                              )
                            : "–",
                          String(agentsOf(row.moves).length),
                          row.off ? "–" : `#${placeIn(data, row.key)}`,
                        ],
                      })),
                      ...profiles.map((one) => ({
                        id: one.key,
                        title: one.name,
                        lead: (
                          <Mark size="large" text={toolLetters(one.base)} />
                        ),
                        note: `A profile of ${providerName(one.base)}`,
                        flags: [
                          { tone: "neutral" as const, word: "Profile" },
                          { tone: "warn" as const, word: "Not used yet" },
                        ],
                        cells: me.alone
                          ? ["–", "0", "–"]
                          : [people(0, data.people.length), "–", "0", "–"],
                      })),
                    ],
                  },
                ]}
              />
              <p className={styles.small}>
                Models and agents are shown as your computer uses them. Asmodeus
                never sees a password or a key.{" "}
                {me.alone ? "You sign" : "Each person signs"} in on{" "}
                {me.alone ? "your" : "their"} own computer, and the key stays
                there.
              </p>
            </div>
            {shown && (
              <Preview
                row={shown}
                list={data}
                onOpen={() => to({ open: shown.key })}
              />
            )}
          </div>
        )}
      </ListState>
      {adding && data && (
        <AddProfile
          base={adding}
          rules={data.rules}
          onClose={() => setAdding(undefined)}
          onAdded={(name) => {
            setAdding(undefined);
            reload();
            done(`Added ${name}. No work goes to it yet.`);
          }}
        />
      )}
    </div>
  );
}
