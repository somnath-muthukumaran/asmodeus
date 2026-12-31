import type { ProviderProfile } from "@asmodeus/contracts";
import {
  Button,
  Flag,
  PageHead,
  Path,
  SettingsGroup,
  SettingsRow,
} from "@asmodeus/ui";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import type { Shared } from "./Detail.tsx";
import { notYet, profilesOf } from "./words.ts";

export function Profile({
  profile,
  list: { rules },
  edits,
  busy,
  change,
  onBack,
}: Shared & { profile: ProviderProfile }) {
  const { ask } = useParts();
  const { connection } = useSession();
  const { name, base, endpoint } = profile;
  return (
    <div className={styles.page}>
      <div className={styles.path}>
        <Path
          steps={[{ label: "Providers", onClick: onBack }, { label: name }]}
        />
      </div>
      <PageHead
        title={name}
        text={`A profile of ${providerName(base)} with its own account or endpoint.`}
        actions={
          edits && (
            <Button
              disabled={busy || !!connection.wait}
              onClick={() =>
                ask({
                  title: `Remove ${name}?`,
                  text: "Its name and its endpoint are removed.",
                  confirmLabel: "Remove profile",
                  danger: true,
                  run: async () => {
                    await change(
                      {
                        ...rules,
                        profiles: profilesOf(rules).filter(
                          (one) => one.key !== profile.key,
                        ),
                      },
                      `Removed ${name}.`,
                    );
                    onBack();
                  },
                })
              }
            >
              Remove
            </Button>
          )
        }
      />
      <div className={styles.scroll}>
        <div className={styles.detail}>
          <span className={styles.flags}>
            <Flag tone="neutral" word="Profile" />
            <Flag tone="warn" word="Not used yet" />
          </span>
          <p className={styles.text}>{notYet}</p>
          <SettingsGroup>
            <SettingsRow
              label="Endpoint"
              text={endpoint ?? `The usual one of ${providerName(base)}`}
            />
            <SettingsRow
              label="Models"
              text={`Those that are allowed for ${providerName(base)}`}
            />
            <SettingsRow label="Fallback order" text="It is not in the order" />
          </SettingsGroup>
        </div>
      </div>
    </div>
  );
}
