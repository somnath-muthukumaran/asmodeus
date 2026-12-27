import {
  type AppShort,
  decisionDefaults,
  type PersonShort,
} from "@asmodeus/contracts";
import { Chip, LinkButton, SidePanel } from "@asmodeus/ui";
import { useState } from "react";
import { roleNames } from "../../app/words.ts";
import { useParts } from "../context.ts";
import styles from "./Decision.module.css";

/** The link that shows who takes which kind of decision. */
export function WhoDecides({
  app,
  people,
}: {
  app: AppShort | undefined;
  people: PersonShort[];
}) {
  const { me } = useParts();
  const [open, setOpen] = useState(false);
  const active = people.filter((p) => p.status === "active");
  return (
    <>
      <LinkButton onClick={() => setOpen(true)}>Who decides what</LinkButton>
      <SidePanel open={open} onOpenChange={setOpen} title="Who decides what">
        <ul className={styles.rules}>
          {decisionDefaults.decisions.map((d) => {
            const { roles, rule } = app?.decisionRules?.[d.key] ?? d;
            const holders = active.filter((p) =>
              p.roles.some((role) => roles.includes(role)),
            );
            const mine = holders.length
              ? me.person.roles.some((role) => roles.includes(role))
              : me.person.roles.includes("owner");
            return (
              <li key={d.key}>
                <span className={styles.line}>
                  <strong>{d.name}</strong>
                  {!me.alone && mine && <Chip>You</Chip>}
                </span>
                <span className={styles.quiet}>{d.about}</span>
                {!me.alone && (
                  <>
                    <span>
                      {roles.map((role) => roleNames[role]).join(" and ")} ·{" "}
                      {rule}
                    </span>
                    <span className={styles.quiet}>
                      {holders.map((p) => p.name).join(", ") ||
                        "Nobody has the role, so the Owner decides."}
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {!me.alone && (
          <p>The Owner can stand in for any role. The record then says so.</p>
        )}
      </SidePanel>
    </>
  );
}
