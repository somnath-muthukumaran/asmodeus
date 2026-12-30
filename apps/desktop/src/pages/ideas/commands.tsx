// Wanting, starting, declining and reopening an idea, each through the outbox.
import {
  type CostEstimate,
  type Idea,
  may,
  type PersonShort,
} from "@asmodeus/contracts";
import { Button, TextArea } from "@asmodeus/ui";
import { type ReactNode, useState } from "react";
import { useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";
import { useParts } from "../../parts/context.ts";
import { range } from "../../parts/decision/money.ts";
import { FormDialog } from "../../parts/FormDialog.tsx";
import { useFirstWork } from "../../parts/first-work/FirstWork.tsx";
import { later, useRun } from "../home/useRun.ts";
import styles from "./Ideas.module.css";

/** A clear change is written down already, so nobody looks into it first. */
export const startName = (idea: Idea) =>
  idea.path === "clear_change" ? "Start the work" : "Start discovery";

export type Commands = {
  /** The id of the idea that something is being done with. */
  busy: string | undefined;
  want: (idea: Idea, wanted: boolean) => void;
  start: (idea: Idea) => void;
  decline: (idea: Idea) => void;
  reopen: (idea: Idea) => void;
};

export function useCommands(
  people: PersonShort[],
  reload: () => void,
): { commands: Commands; dialog: ReactNode } {
  const { me, ask, done, go } = useParts();
  const { api, outbox, connection } = useSession();
  const first = useFirstWork();
  const [busy, setBusy] = useState<string>();
  const [declining, setDeclining] = useState<Idea>();

  const send = async (path: string, body: object, what: string) => {
    if (connection.wait) done(later);
    await outbox.command(path, { ...body }, what);
    reload();
  };
  /** One at a time, and says what went wrong. */
  const once = async (idea: Idea, does: () => Promise<void>) => {
    if (busy) return;
    setBusy(idea.id);
    try {
      await does();
    } catch (error) {
      done(plain(error));
    }
    setBusy(undefined);
  };
  const reopen = (idea: Idea) =>
    send(
      "/commands/reopen",
      { ideaId: idea.id },
      `Opening ${idea.number} again`,
    );

  /** What it will cost, for those who may see money. Never holds a start up. */
  const price = async (idea: Idea) => {
    if (!may(me, "costs", "view")) return "";
    try {
      const { range: about, noPrice = [] } = await api.request<CostEstimate>(
        `/costs/estimate?itemKind=idea&itemId=${idea.id}`,
      );
      return [
        about.high > 0 &&
          ` The whole idea costs about ${range(about.low, about.high)}. You see the price again before anything is built.`,
        noPrice.length > 0 &&
          ` ${noPrice.join(", ")} ${noPrice.length === 1 ? "has" : "have"} no known price.`,
      ]
        .filter(Boolean)
        .join("");
    } catch {
      return "";
    }
  };

  const commands: Commands = {
    busy,
    want: (idea, wanted) =>
      void once(idea, () =>
        send(
          "/commands/want",
          { ideaId: idea.id, wanted },
          `Your vote for ${idea.number}`,
        ),
      ),
    start: (idea) =>
      void once(idea, async () => {
        if (!(await first.ready(idea.appId))) return;
        const name = startName(idea);
        ask({
          title: `${name} for ${idea.title}?`,
          text: `${
            idea.path === "clear_change"
              ? "An agent plans the tickets for what is written down."
              : "An agent reads the code and what is written here, then asks you questions."
          }${await price(idea)}`,
          confirmLabel: name,
          run: async () => {
            await send(
              "/commands/start",
              { itemKind: "idea", itemId: idea.id },
              `Starting ${idea.number}`,
            );
            done(`${idea.title} has started. It shows in Running.`);
            if (idea.state !== "new") go(`/ideas/${idea.number}`);
          },
        });
      }),
    decline: setDeclining,
    reopen: (idea) =>
      void once(idea, async () => {
        await reopen(idea);
        done(`${idea.title} is open again.`);
      }),
  };

  return {
    commands,
    dialog: (
      <>
        {first.dialog}
        {declining && (
          <Decline
            idea={declining}
            owner={people.find((p) => p.id === declining.ownerId)}
            onClose={() => setDeclining(undefined)}
            onSend={async (reason) => {
              await send(
                "/commands/decline",
                { ideaId: declining.id, reason },
                `Declining ${declining.number}`,
              );
              setDeclining(undefined);
              done(`Declined ${declining.title}.`, () => reopen(declining));
            }}
          />
        )}
      </>
    ),
  };
}

function Decline({
  idea,
  owner,
  onClose,
  onSend,
}: {
  idea: Idea;
  owner: PersonShort | undefined;
  onClose: () => void;
  onSend: (reason: string) => Promise<void>;
}) {
  const { me } = useParts();
  const { busy, refused, run } = useRun();
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const mine = idea.ownerId === me.person.id;
  const error = missing ? "Say why it is not going ahead." : refused;
  return (
    <FormDialog
      title={`Decline ${idea.title}?`}
      description={`${
        mine || !owner
          ? "It moves to Not going ahead."
          : `${owner.name} sees your reason in Inbox.`
      } It can be opened again later.`}
      lost={reason.trim() ? "The reason is not saved." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            const why = reason.trim();
            if (why) run(() => onSend(why));
            else setMissing(true);
          }}
        >
          <TextArea
            label="Why this idea is not going ahead"
            maxLength={1000}
            value={reason}
            onChange={(event) => {
              setMissing(false);
              setReason(event.target.value);
            }}
            {...(error && { error })}
          />
          <span className={styles.line}>
            <Button type="submit" variant="danger" busy={busy}>
              Decline
            </Button>
            <Button onClick={close}>Cancel</Button>
          </span>
        </form>
      )}
    </FormDialog>
  );
}
