// The message box and the messages in each of their states.
import type { Attachment, Message } from "@asmodeus/contracts";
import { Chip, ViewSwitch } from "@asmodeus/ui";
import { useState } from "react";
import { type Api, ApiError } from "../../app/api.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { type Parts, PartsContext, useParts } from "../context.ts";
import { Talk } from "../message-box/Talk.tsx";
import { TalkBox } from "../message-box/TalkBox.tsx";

const states = [
  "empty",
  "with files",
  "uploading",
  "sending",
  "working",
  "stopped",
  "offline",
  "error",
] as const;
type State = (typeof states)[number];

const never = new Promise<never>(() => {});
const file = (name: string) =>
  ({
    id: name,
    kind: "file",
    name,
    size: 90_000,
    forAgent: true,
  }) as Attachment;

function world(state: State, person: string): Session {
  // The box shows the files of its draft only.
  if (state === "with files") {
    localStorage.setItem(
      `asmodeus.draft.${person}.gallery/with files`,
      JSON.stringify({ text: "", way: {}, files: ["plan.pdf", "screen.png"] }),
    );
  }
  const api = {
    request: async () =>
      state === "with files" ? [file("plan.pdf"), file("screen.png")] : [],
    upload: () => never,
  } as unknown as Api;
  return {
    api,
    connection: connectionOf({
      online: state !== "offline",
      server: state !== "offline",
      alone: false,
    }),
    outbox: new Outbox(api, "gallery-talk", () => {}),
    listen: () => () => {},
    last: new Map(),
  };
}

const at = new Date(Date.now() - 4 * 60_000).toISOString();
const said = (id: string, text: string, personId?: string) =>
  ({
    id,
    revision: 1,
    createdAt: at,
    chatId: "c",
    text,
    ...(personId && { personId }),
  }) as Message;

export function TalkStates() {
  const parts = useParts();
  const [state, setState] = useState<State>("empty");
  const [sessions] = useState(() => new Map<State, Session>());
  let session = sessions.get(state);
  if (!session) {
    session = world(state, parts.me.person.id);
    sessions.set(state, session);
  }
  // Made-up models, so that the options have something to offer.
  const me: Parts["me"] = {
    ...parts.me,
    person: {
      ...parts.me.person,
      tools: [
        {
          tool: "claude",
          ready: true,
          usedUp: false,
          models: { standard: "made-up-model" },
          efforts: { "made-up-model": ["low", "medium", "high"] },
        },
      ],
    },
  };
  const messages = [
    said("1", "Where is the gate of the garden set?", me.person.id),
    said("2", "In the plan of the garden, next to the shed."),
    said("3", "Move it to the north side.", me.person.id),
  ];

  return (
    <section aria-label="Talk">
      <h2>Talk</h2>
      <ViewSwitch
        label="State of the box"
        options={states.map((value) => ({ value, label: value }))}
        value={state}
        onValueChange={(next) => setState(next as State)}
      />
      <PartsContext value={{ ...parts, me }}>
        <SessionContext value={session}>
          <Talk messages={messages} onEdit={async () => {}} />
          <TalkBox
            key={state}
            place={`gallery/${state}`}
            label="Message"
            placeholder="Attach a file to see it upload, or send to see the state"
            attachTo={{ kind: "person", id: me.person.id }}
            inApp={<Chip>Garden</Chip>}
            {...(state === "working" && {
              working: {
                text: "Reading the plan",
                onStop: () => setState("stopped"),
              },
            })}
            onSend={() =>
              state === "error"
                ? Promise.reject(
                    new ApiError("internal", "The server does not answer."),
                  )
                : never
            }
          />
        </SessionContext>
      </PartsContext>
    </section>
  );
}
