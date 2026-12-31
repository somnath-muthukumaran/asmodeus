// The repositories of an app: how each one runs, and what a person can change.
import type { AppDetails, Repository } from "@asmodeus/contracts";
import {
  Button,
  Mark,
  Menu,
  type MenuItem,
  SettingsGroup,
  SettingsRow,
} from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import type { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import { HowItRuns } from "./HowItRuns.tsx";
import { TestEnvironment } from "./TestEnvironment.tsx";
import type { SendApp } from "./useApp.ts";
import { docsOf, howItRuns, partOf } from "./words.ts";

export function Code({
  one,
  may,
  fixed,
  send,
  run,
  onAdd,
}: {
  one: AppDetails;
  may: boolean;
  fixed: boolean;
  send: SendApp;
  run: ReturnType<typeof useRun>["run"];
  onAdd: () => void;
}) {
  const { ask, done } = useParts();
  const { connection } = useSession();
  const [open, setOpen] = useState<{ what: "run" | "test"; id: string }>();
  const { app, repositories } = one;
  const close = () => setOpen(undefined);
  const wait = connection.wait;

  const items = (repository: Repository): MenuItem[] => {
    const { id, name } = repository;
    const part = partOf(one, id);
    const path = `/repositories/${id}`;
    return [
      {
        label: "Languages and how it runs",
        onSelect: () => setOpen({ what: "run", id }),
      },
      ...(part?.kind === "opens" && repositories.length > 1
        ? [
            {
              label: part.testEnvironment
                ? "Change its test environment"
                : "Name a test environment",
              onSelect: () => setOpen({ what: "test", id }),
            },
          ]
        : []),
      ...(part?.testEnvironment
        ? [
            {
              label: "Take back the test environment",
              onSelect: () =>
                run(async () => {
                  await send("DELETE", `${path}/test-environment`);
                  done(`The test environment of ${name} is not used any more.`);
                }),
            },
          ]
        : []),
      {
        label: `Take ${name} out of the app`,
        danger: true,
        disabled: repositories.length === 1,
        ...(repositories.length === 1 && {
          note: "An app needs one repository at least",
        }),
        onSelect: () =>
          ask({
            title: `Take ${name} out of ${app.name}?`,
            text: "Its code and its history stay as they are. Agents of this app do not change it any more, and another app can have it.",
            confirmLabel: "Take it out",
            danger: true,
            run: async () => {
              await send("DELETE", path);
              done(`${name} does not belong to ${app.name} any more.`);
            },
          }),
      },
    ];
  };

  const shown = repositories.find((repository) => repository.id === open?.id);
  return (
    <section className={styles.part}>
      <SettingsGroup heading="Code and docs">
        {repositories.length === 0 && <SettingsRow label="No code yet" />}
        {repositories.map((repository) => {
          const part = partOf(one, repository.id);
          const test = part?.testEnvironment;
          return (
            <SettingsRow
              key={repository.id}
              label={repository.name}
              mark={<Mark text={repository.name.slice(0, 2).toUpperCase()} />}
              text={[
                repository.languages.join(", ") || "No language known",
                howItRuns(part),
                repository.place,
                `branch ${repository.mainBranch}`,
                ...(test ? [`test environment ${test.address}`] : []),
              ].join(" · ")}
            >
              {may && (
                <Menu
                  align="end"
                  trigger={
                    <Button
                      disabled={fixed}
                      title={wait}
                      aria-label={`Change ${repository.name}`}
                    >
                      Change
                    </Button>
                  }
                  items={items(repository)}
                />
              )}
            </SettingsRow>
          );
        })}
        <SettingsRow label="Documents" text={docsOf(one)} />
        <SettingsRow
          label="More code"
          text={
            repositories.length > 1
              ? "A ticket can change several of them. What they promise each other is settled and tested first."
              : "An app can have several repositories, also in different languages."
          }
        >
          {may && (
            <Button disabled={fixed} title={wait} onClick={onAdd}>
              Add a repository
            </Button>
          )}
        </SettingsRow>
      </SettingsGroup>
      {shown && open?.what === "run" && (
        <HowItRuns one={one} repository={shown} send={send} onClose={close} />
      )}
      {shown && open?.what === "test" && (
        <TestEnvironment
          one={one}
          repository={shown}
          send={send}
          onClose={close}
        />
      )}
    </section>
  );
}
