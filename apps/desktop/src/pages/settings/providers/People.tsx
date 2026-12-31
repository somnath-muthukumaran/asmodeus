import type {
  ProviderList,
  ProviderPerson,
  ProviderRow,
} from "@asmodeus/contracts";
import {
  Avatar,
  Button,
  SettingsGroup,
  SettingsRow,
  Status,
} from "@asmodeus/ui";
import { roleNames } from "../../../app/words.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import type { Run } from "./useProviders.ts";
import { connectionOf, connections } from "./words.ts";

/** Who is connected. Never with which account. */
export function People({
  row,
  list,
  fixed,
  run,
  reload,
}: {
  row: ProviderRow;
  list: ProviderList;
  fixed: boolean;
  run: Run;
  reload: () => void;
}) {
  const { me, done } = useParts();
  const { api } = useSession();
  const tool = providerName(row.key);
  const send = async (method: "PUT" | "DELETE", person: ProviderPerson) => {
    await api.request(
      `/providers/${encodeURIComponent(row.key)}/reminders/${encodeURIComponent(person.id)}`,
      { method },
    );
    reload();
  };
  return (
    <div className={styles.part}>
      <p className={styles.text}>
        Status only. Accounts, keys, prompts and the cost of a person are never
        shown here.
      </p>
      <SettingsGroup>
        {list.people.map((person) => {
          const state = connectionOf(person, row.key);
          const own = person.id === me.person.id;
          const reminded = person.reminded.includes(row.key);
          return (
            <SettingsRow
              key={person.id}
              label={own ? `${person.name} (you)` : person.name}
              mark={<Avatar name={person.name} />}
              text={person.roles.map((role) => roleNames[role]).join(", ")}
            >
              <Status plain {...connections[state]} />
              {!own && state !== "connected" && !row.off && (
                <Button
                  disabled={fixed || reminded}
                  aria-label={
                    reminded
                      ? `${person.name} was reminded`
                      : `Remind ${person.name}`
                  }
                  onClick={() =>
                    run(async () => {
                      await send("PUT", person);
                      done(
                        `${person.name} has a message “Sign in to ${tool}” in the Inbox.`,
                        () => send("DELETE", person),
                      );
                    })
                  }
                >
                  {reminded ? "Reminded" : "Remind"}
                </Button>
              )}
            </SettingsRow>
          );
        })}
      </SettingsGroup>
    </div>
  );
}
