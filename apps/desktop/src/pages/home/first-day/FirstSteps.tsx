// "Your first steps": what a new or a joined person does first. A step is done
// wherever it was done, so nothing is ticked by hand.
import { type FirstSteps as Facts, may } from "@asmodeus/contracts";
import { Button, TodoRows } from "@asmodeus/ui";
import { usePrefs } from "../../../app/prefs.ts";
import { useLoaded } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { listed } from "../../new-app/words.ts";
import { providerName } from "../../running/rows.ts";
import { peopleStep, useStep } from "../../setup/steps.ts";

export function FirstSteps({ onWrite }: { onWrite: () => void }) {
  const { me, go } = useParts();
  const [prefs, save] = usePrefs(me.person.id);
  const [, openStep] = useStep(me);
  const { data: now } = useLoaded<Facts>("/first-steps", [
    "person",
    "idea",
    "ticket",
    "decision",
  ]);
  // Before the facts are there, and when they do not come, nothing is said.
  if (prefs.stepsHidden || !Array.isArray(now?.tools)) return null;

  const setup = (step: number) => {
    openStep(step);
    go("/setup");
  };
  const connected = now.tools.length > 0;
  const tools = {
    id: "tools",
    done: connected,
    title: connected
      ? "Your coding agents are connected"
      : "Connect a coding agent",
    line: connected
      ? `${listed(now.tools.map(providerName))} on this computer`
      : "Agents work with your own account",
    action: <Button onClick={() => setup(1)}>Connect</Button>,
  };
  const joined = [
    tools,
    {
      id: "decide",
      done: now.decided,
      title: now.decided
        ? "You took your first decision"
        : "Take the first decision that waits for you",
      ...(!now.decided && {
        line: "It stands in your Inbox, with everything you need to decide",
      }),
      action: <Button onClick={() => go("/inbox")}>Open Inbox</Button>,
    },
    ...(may(me, "knowledge", "view")
      ? [
          {
            id: "read",
            done: !!prefs.knowledgeSeen,
            title: "Read the first page",
            line: "Knowledge says what the app is and how it is built",
            action: (
              <Button onClick={() => go("/knowledge")}>Open Knowledge</Button>
            ),
          },
        ]
      : []),
  ];
  const mayInvite = may(me, "people", "edit");
  const began = [
    tools,
    {
      id: "begin",
      done: now.begun,
      title: now.begun
        ? "You said what to build or change first"
        : "Say what to build or change first",
      ...(!now.begun && {
        line: "A sentence is enough. An agent asks for the rest",
      }),
      action: <Button onClick={onWrite}>Write it</Button>,
    },
    {
      id: "approve",
      done: now.approved,
      title: now.approved
        ? "You said yes to the first result"
        : "Say if the brief is right",
      line: now.approved
        ? "Agents go on from there"
        : now.begun
          ? "The question comes in the chat, and in your Inbox"
          : "An agent writes it from your answers",
      ...(now.begun && {
        action: <Button onClick={() => go("/inbox")}>Open Inbox</Button>,
      }),
    },
    {
      id: "invite",
      done: now.others > 0,
      title:
        now.others > 0
          ? `${now.others} more ${now.others === 1 ? "person" : "people"} in your team`
          : "Invite your team",
      ...(!now.others && { line: "You can also do this later, or work alone" }),
      ...(mayInvite && {
        action: <Button onClick={() => setup(peopleStep)}>Invite</Button>,
      }),
    },
  ];
  const rows = now.joined ? joined : began;
  if (rows.every((row) => row.done)) return null;
  return (
    <TodoRows
      label="Your first steps"
      rows={rows}
      actions={
        <Button variant="quiet" onClick={() => save({ stepsHidden: true })}>
          Hide
        </Button>
      }
    />
  );
}
