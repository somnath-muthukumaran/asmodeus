// The last page: what is set up now.
import type { AppShort, PersonShort, ToolChecks } from "@asmodeus/contracts";
import { Button, PreviewRows } from "@asmodeus/ui";
import { usePrefs } from "../../app/prefs.ts";
import { roleNames } from "../../app/words.ts";
import { useLoaded } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { providerName } from "../running/rows.ts";
import styles from "./Setup.module.css";

export function Summary({
  joined = false,
  onDone,
}: {
  joined?: boolean;
  onDone: () => void;
}) {
  const { me } = useParts();
  const [prefs] = usePrefs(me.person.id);
  const apps = useLoaded<AppShort[]>("/apps", ["app"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const checks = useLoaded<ToolChecks>("/tool-checks", ["person"]);
  const tools = [
    ...new Set([
      ...(me.person.tools ?? [])
        .filter((one) => one.ready)
        .map((one) => one.tool),
      ...(checks.data?.tools ?? [])
        .filter((one) => one.state === "works")
        .map((one) => one.tool),
    ]),
  ];
  const app =
    apps.data?.find((one) => one.id === prefs.app) ?? apps.data?.at(-1);
  const count = (status: PersonShort["status"]) =>
    people.data?.filter((one) => one.status === status).length ?? 0;
  const [active, invited] = [count("active"), count("invited")];
  const line = (loading: boolean, text: string) => (loading ? "…" : text);
  return (
    <>
      <div className={styles.words}>
        <h1 className={styles.title} tabIndex={-1}>
          {joined
            ? `You joined ${me.organisation?.name ?? "Asmodeus"}`
            : `${me.organisation?.name ?? "Asmodeus"} is ready`}
        </h1>
        <p className={styles.text}>
          {joined
            ? `Your role is ${me.person.roles.map((one) => roleNames[one]).join(" and ")}. Home shows what waits for you.`
            : "On Home you say what to build or change next."}
        </p>
      </div>
      <PreviewRows
        label="What is set up"
        rows={[
          {
            id: "tools",
            label: "AI providers",
            line: line(
              checks.loading,
              tools.map(providerName).join(", ") ||
                (joined
                  ? "None yet. Connect one in Your settings."
                  : "None yet. Agents can work when one is connected."),
            ),
          },
          {
            id: "app",
            label: joined ? "Apps" : "App",
            line: line(
              apps.loading,
              (joined
                ? apps.data?.map((one) => one.name).join(", ")
                : app?.name) || "None yet",
            ),
          },
          {
            id: "people",
            label: "People",
            line: line(
              people.loading,
              [
                active > 1 ? `${active} people` : "Only you, for now",
                invited > 0 && `${invited} invited`,
              ]
                .filter(Boolean)
                .join(" · "),
            ),
          },
        ]}
      />
      <div className={styles.buttons}>
        <Button variant="main" onClick={onDone}>
          Go to Home
        </Button>
      </div>
    </>
  );
}
