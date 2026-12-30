// Older versions to read, and two versions side by side in one text.
import type { Document } from "@asmodeus/contracts";
import {
  Button,
  Checkbox,
  ComparedText,
  compareParts,
  Menu,
  PageState,
  Written,
} from "@asmodeus/ui";
import { useLoaded } from "../../../lib/session.ts";
import { count } from "../../tickets/words.ts";
import styles from "./Requirements.module.css";

/** What a person looks at: the text now, an older one, or what is different. */
export type Look =
  | { kind: "now" }
  | { kind: "old"; version: number }
  | { kind: "compare"; version: number; only: boolean };

const none: never[] = [];

/** What an older version is good for now. */
export const placeOf = (one: Document, now: Document, all: Document[]) => {
  const inUse =
    now.state !== "signed" &&
    all.find((two) => two.state === "signed")?.version === one.version;
  if (inUse) return `in use until v${now.version} is signed`;
  const next = all
    .map((two) => two.version)
    .filter((version) => version > one.version)
    .sort((a, b) => a - b)[0];
  return `replaced by v${next ?? now.version}`;
};

/** Chooses a version, and what to compare it with. */
export function Choosing({
  now,
  all,
  look,
  onLook,
}: {
  now: Document;
  /** The newest first. */
  all: Document[];
  look: Look;
  onLook: (look: Look) => void;
}) {
  const older = all.filter((one) => one.version !== now.version);
  const [last] = older;
  if (!last) return <strong>v{now.version}</strong>;
  const shown = look.kind === "old" ? look.version : now.version;
  const comparing = look.kind === "compare";
  return (
    <>
      <Menu
        trigger={
          <Button aria-label={`Version ${shown}. Choose another one`}>
            v{shown}
          </Button>
        }
        items={[
          {
            label: `v${now.version} · the newest`,
            onSelect: () => onLook({ kind: "now" }),
          },
          ...older.map((one) => ({
            label: `v${one.version} · ${placeOf(one, now, all)}`,
            onSelect: () => onLook({ kind: "old", version: one.version }),
          })),
        ]}
      />
      {look.kind !== "old" && (
        <Button
          aria-pressed={comparing}
          onClick={() =>
            onLook(
              comparing
                ? { kind: "now" }
                : { kind: "compare", version: last.version, only: true },
            )
          }
        >
          Compare with v{comparing ? look.version : last.version}
        </Button>
      )}
      {comparing && (
        <Checkbox
          label="Only what changed"
          checked={look.only}
          onCheckedChange={(only) => onLook({ ...look, only })}
        />
      )}
    </>
  );
}

/** An older version to read, or what is different since. Nothing can be done in it. */
export function Older({
  now,
  look,
  place,
  onNow,
}: {
  now: Document;
  look: Exclude<Look, { kind: "now" }>;
  /** What the older version is good for now. */
  place: string;
  onNow: () => void;
}) {
  const before = useLoaded<Document>(
    `/documents/${now.id}/versions/${look.version}`,
    [],
  );
  if (before.error)
    return (
      <PageState
        kind="error"
        text={before.error}
        action={<Button onClick={before.reload}>Try again</Button>}
      />
    );
  if (!before.data) return <PageState kind="loading" />;
  const from = before.data.parts ?? none;
  const to = now.parts ?? none;
  const comparing = look.kind === "compare";
  const changes = comparing
    ? compareParts(from, to).filter((one) => one.kind !== "same").length
    : 0;
  return (
    <>
      <article
        aria-label={
          comparing
            ? `Requirements, v${look.version} and v${now.version}`
            : `Requirements, v${look.version}`
        }
        className={styles.text}
      >
        <div className={styles.section}>
          {comparing ? (
            <ComparedText before={from} after={to} onlyChanges={look.only} />
          ) : (
            <Written text={before.data.content ?? ""} />
          )}
        </div>
      </article>
      <div className={styles.foot}>
        <span>
          {comparing
            ? changes
              ? `${count(changes, "place is", "places are")} different in v${now.version}.`
              : "Both versions have the same text."
            : `You read v${look.version}. It is ${place}.`}
        </span>
        <span className={styles.end}>
          <Button onClick={onNow}>
            {comparing ? "Stop comparing" : `Go to v${now.version}`}
          </Button>
        </span>
      </div>
    </>
  );
}
