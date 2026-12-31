// One card says what the release needs now, with the buttons for it.
import type { AppShort, InboxCard, may, Release } from "@asmodeus/contracts";
import { Button, NowCard, type NowCardProps } from "@asmodeus/ui";
import { useParts } from "../../parts/context.ts";
import { Decision } from "../../parts/decision/Decision.tsx";
import { useTechnical } from "../../parts/technical.tsx";
import { count, dayOf, inLine } from "../tickets/words.ts";
import { type Phase, type Row, titlesOf, versionOf } from "./facts.ts";
import styles from "./Releases.module.css";

export type Steps = {
  goOn: () => void;
  reopen: () => void;
  released: () => void;
  changeDate: () => void;
  move: (ids: string[]) => void;
  add: () => void;
  readNote: () => void;
  copyNote: () => void;
};

const idsOf = (rows: Row[]) => rows.map((row) => row.item.ticket.id);
const be = (rows: Row[]) => (rows.length === 1 ? "is" : "are");

export function Now({
  release,
  phase,
  rows,
  card,
  app,
  mayPlan,
  mayDecide,
  names,
  noteLines,
  steps,
}: {
  release: Release;
  phase: Phase;
  rows: Row[];
  card: InboxCard | undefined;
  app: AppShort | undefined;
  mayPlan: boolean;
  /** About whether it is ready. */
  mayDecide: boolean;
  names: { id: string; name: string }[];
  /** How long the release note is. */
  noteLines: number;
  steps: Steps;
}) {
  const { me, go, done } = useParts();
  const [technical] = useTechnical();
  if (phase === "ask" && card) {
    return (
      <div>
        <Decision card={card} now={Date.now()} />
        {noteLines > 0 && (
          <div className={styles.beside}>
            <span>Release note · {count(noteLines, "line")}</span>
            <Button onClick={steps.readNote}>Read it</Button>
          </div>
        )}
      </div>
    );
  }

  const today = new Date();
  const open = ({ item: { ticket } }: Row) =>
    go(`/tickets/${encodeURIComponent(ticket.number)}`);
  const left = rows.filter((row) => !row.merged);
  const far = left.filter((row) => row.far);
  const soon = left.filter((row) => !row.far);

  const whatNow = (): NowCardProps => {
    switch (phase) {
      case "cancelled":
        return {
          kind: "Cancelled",
          title: "This release is cancelled",
          text: release.ticketIds.length
            ? "Its tickets went back to “No release yet”, and the work on them goes on."
            : "It had no tickets.",
          actions: mayPlan && <Button onClick={steps.reopen}>Reopen</Button>,
        };
      case "released":
        return {
          kind: "Released",
          icon: "approve",
          tone: "good",
          title: release.releasedAt
            ? `Released on ${dayOf(release.releasedAt.slice(0, 10), today)}`
            : "This release is out",
          text: `${count(rows.length, "ticket")} went out with it.`,
        };
      case "ready": {
        const version = versionOf(release, app?.repositories ?? []);
        const copy = async () => {
          try {
            await navigator.clipboard.writeText(
              version.map((one) => `${one.name} ${one.commit}`).join("\n"),
            );
            done("Copied the version.");
          } catch {
            done("Could not copy.");
          }
        };
        return {
          kind: "Ready to release",
          icon: "approve",
          tone: "good",
          title: "Your pipeline can take it from here",
          text: "Asmodeus stops at this point. If you like, mark it as released when it is live, so that everyone sees it.",
          rows: version.map((one, at) => ({
            id: one.id,
            title: version.length > 1 ? one.name : "Version to deploy",
            line: `main · ${technical ? one.commit : one.commit.slice(0, 7)}`,
            action: at === 0 && (
              <Button onClick={() => void copy()}>
                {version.length > 1 ? "Copy all" : "Copy"}
              </Button>
            ),
          })),
          actions: (
            <>
              {mayPlan && (
                <Button onClick={steps.released}>Mark as released</Button>
              )}
              {noteLines > 0 && (
                <Button onClick={steps.copyNote}>Copy the release note</Button>
              )}
            </>
          ),
        };
      }
      case "hold": {
        const flag = release.flags.find((one) => one.kind === "paused");
        const by = flag?.clearedBy?.personId;
        const who =
          by === me.person.id ? "you" : names.find((p) => p.id === by)?.name;
        return {
          kind: "On hold",
          icon: "stop",
          title: who && !me.alone ? `On hold by ${who}` : "On hold",
          text: `${flag?.reason ? `“${flag.reason}” ` : ""}The merged tickets stay in main.`,
          actions: mayDecide && (
            <Button variant="main" onClick={steps.goOn}>
              Go on
            </Button>
          ),
        };
      }
      case "empty":
        return {
          kind: "New release",
          icon: "tickets",
          title: "No tickets yet",
          text: mayPlan
            ? "Add tickets that have no release, or choose this release when you split an idea."
            : "Somebody who plans releases adds the tickets.",
          actions: mayPlan && (
            <Button variant="main" onClick={steps.add}>
              Add tickets
            </Button>
          ),
        };
      case "failed": {
        const failed = left.filter((row) => row.entry?.state === "failed");
        const [first] = failed;
        const stops = first?.entry?.stops;
        return {
          kind: "A merge failed",
          icon: "stale",
          tone: "bad",
          title: first?.entry?.takeBack
            ? `${titlesOf(failed.slice(0, 1))} could not be taken out`
            : `${titlesOf(failed.slice(0, 1))} does not fit yet`,
          text: [
            first?.entry?.why &&
              `When it was put together with main: ${inLine(first.entry.why)}.`,
            stops
              ? "Only a part of it is in main, so nothing else is merged before this is settled."
              : "Nothing broken went into main. The agent is fixing it.",
          ]
            .filter(Boolean)
            .join(" "),
          actions: first && (
            <>
              <Button variant="main" onClick={() => open(first)}>
                Open the ticket
              </Button>
              {mayPlan && !stops && !first.entry?.takeBack && (
                <Button onClick={() => steps.move(idsOf([first]))}>
                  Release without it
                </Button>
              )}
            </>
          ),
        };
      }
      case "merging": {
        const now = left.filter((row) => row.entry?.state === "merging");
        return {
          kind: "Merging",
          busy: true,
          title: `${titlesOf(now)} ${be(now)} put together with main`,
          text: "All tests run on the result. If one fails, nothing goes into main.",
        };
      }
      case "late":
        return {
          kind: "Late",
          icon: "stale",
          tone: "bad",
          title: `${far.length === 1 ? titlesOf(far) : count(far.length, "ticket")} ${far.length === 1 ? "holds" : "hold"} this release up`,
          text: [
            `${titlesOf(far)} ${be(far)} far from done.`,
            rows.length > far.length &&
              (soon.length
                ? `Without ${far.length === 1 ? "it" : "them"}, the other ${rows.length - far.length} ${rows.length - far.length === 1 ? "needs" : "need"} only a few more decisions.`
                : "All others are in main."),
          ]
            .filter(Boolean)
            .join(" "),
          actions: mayPlan && (
            <>
              <Button variant="main" onClick={() => steps.move(idsOf(far))}>
                {far.length === 1
                  ? "Move it to a later release"
                  : `Move these ${far.length} to a later release`}
              </Button>
              <Button onClick={steps.changeDate}>Change the date</Button>
            </>
          ),
        };
      default: {
        const mine = left.filter((row) => row.item.needs > 0);
        const asked = left.filter((row) => row.item.asked).length;
        const shown = far.length ? left.filter((row) => row.item.asked) : left;
        return {
          kind: asked ? `${count(asked, "decision")} to go` : "Work goes on",
          tone: mine.length ? "you" : "quiet",
          title: far.length
            ? "Agents and people are still working"
            : "Nearly there",
          text: far.length
            ? `${far.length > 3 ? count(far.length, "ticket") : titlesOf(far)} ${be(far)} not done yet.${shown.length ? " These can move on now:" : ""}`
            : `After ${left.length === 1 ? "this" : "these"}, ${mayDecide ? "you can say" : "somebody can say"} that the release is ready.`,
          rows: shown.map((row) => ({
            id: row.item.ticket.id,
            title: row.item.ticket.title,
            line: row.line,
            action: row.item.needs > 0 && (
              <Button
                variant="main"
                aria-label={`Decide: ${row.item.ticket.title}`}
                onClick={() => open(row)}
              >
                Decide
              </Button>
            ),
          })),
        };
      }
    }
  };
  return <NowCard {...whatNow()} />;
}

export const mayDecideRelease = (
  me: Parameters<typeof may>[0] & { person: { roles: string[] } },
  roles: string[],
) =>
  me.alone ||
  me.person.roles.some((role) => role === "owner" || roles.includes(role));
