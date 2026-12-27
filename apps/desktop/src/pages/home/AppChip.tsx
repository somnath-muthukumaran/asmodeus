// Which app a new chat belongs to, or none.
import type { AppShort } from "@asmodeus/contracts";
import {
  Button,
  Icon,
  IconButton,
  lettersOf,
  Mark,
  PickMenu,
} from "@asmodeus/ui";
import styles from "./Home.module.css";

export function AppChip({
  apps,
  app,
  onPick,
}: {
  apps: AppShort[];
  app: AppShort | undefined;
  /** An empty id is no app. */
  onPick: (id: string) => void;
}) {
  if (apps.length === 0) return null;
  return (
    <span className={styles.chip}>
      <PickMenu
        title="Send this to"
        options={apps.map((one) => ({
          value: one.id,
          label: one.name,
          start: <Mark text={lettersOf(one.name)} size="small" />,
        }))}
        value={app?.id}
        onPick={onPick}
        trigger={
          <Button
            variant="quiet"
            title="Optional. Pick an app to send build work straight there, or leave it empty to just chat."
          >
            {app ? (
              <>
                <Mark text={lettersOf(app.name)} size="small" />
                in {app.name}
              </>
            ) : (
              <>
                <Icon name="plus" />
                Pick an app
              </>
            )}
            <Icon name="chevron" />
          </Button>
        }
      />
      {app && (
        <IconButton
          icon="close"
          label="Remove the app"
          title="Remove the app. It becomes just a chat."
          onClick={() => onPick("")}
        />
      )}
    </span>
  );
}
