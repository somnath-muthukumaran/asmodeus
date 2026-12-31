// Agents and skills belong to one app. This asks which one, when none is open.
import { Button, Icon, PageHead, PickMenu } from "@asmodeus/ui";
import type { ReactNode } from "react";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { ListState } from "../../parts/ListState.tsx";
import { ToHome } from "../home/first-day/Empty.tsx";
import styles from "./agents/AiTeam.module.css";

export function OneApp({
  title,
  about,
  each,
  none,
  children,
}: {
  title: string;
  about: string;
  /** What each app has for itself. */
  each: string;
  none: { title: string; text: string };
  children: (id: string, pick: ReactNode) => ReactNode;
}) {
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
  if (shown) return children(shown.id, pick);
  return (
    <div className={styles.page}>
      <PageHead title={title} text={about} {...(back && { back })} />
      <ListState
        total={0}
        empty={
          apps.length
            ? { title: "Which app is it about?", text: each, action: pick }
            : { ...none, action: <ToHome /> }
        }
      >
        {null}
      </ListState>
    </div>
  );
}
