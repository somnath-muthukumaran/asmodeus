// The box in which a person talks to an agent: the look of the shared box, with
// the draft, the files and the sending.
import type { AttachedTo, MessageWay } from "@asmodeus/contracts";
import { MessageBox, NotSaved } from "@asmodeus/ui";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Api } from "../../app/api.ts";
import { useFiles } from "../../files/useFiles.ts";
import { useDraft } from "../../lib/drafts.ts";
import type { Outbox } from "../../lib/outbox.ts";
import { useSession } from "../../lib/session.ts";
import { plain } from "../asking.tsx";
import { useParts } from "../context.ts";
import { modeLabel, nextMode, Options, wayOf } from "./Options.tsx";

export type Outgoing = {
  /** Empty when the message is only files. */
  text: string;
  way: MessageWay;
  /** Files that were kept for this message. */
  attachmentIds: string[];
};

/**
 * `place` names the draft, for example "home" or "ticket/t1". Files are kept
 * for `attachTo`: the person for a new message, or else the item itself.
 * `loose` is a talk outside any app. `onSend` resolves once the server has
 * taken the message; only then its text and files go. The chosen way stays.
 */
export type TalkBoxProps = {
  place: string;
  label: string;
  placeholder?: string;
  attachTo: { kind: AttachedTo; id: string };
  /** Says where the message goes. */
  inApp?: ReactNode;
  loose?: boolean;
  /** Set while an agent works on it. */
  working?: { text: string; onStop: () => void } | undefined;
  /** Stops what works in the background, while a message can still be sent. */
  onStop?: (() => void) | undefined;
  onSend: (message: Outgoing) => Promise<unknown>;
  /** Asked before sending. When it says no, everything stays in the box. */
  before?: (() => Promise<boolean>) | undefined;
};

/** The text and the files of a message, as they were handed over. */
type Sent = { text: string; files: string[] };
type Draft = {
  text: string;
  way: MessageWay;
  /** The files that were added in this box. */
  files?: string[];
  /** Set while it is on its way, also for the next start of the app. */
  sending?: Sent;
};
const empty: Draft = { text: "", way: {} };

/** The draft without what it does not need, so that an empty one is not kept. */
const tidy = ({ text, way, files, sending }: Draft): Draft => ({
  text,
  way,
  ...(files?.length && { files }),
  ...(sending && { sending }),
});

type Failed = { reason: unknown } | undefined;
type Place = {
  /** Set while this app waits for the answer. */
  end?: ((failed: Failed) => void) | undefined;
  /** Takes a file that has arrived into the draft. */
  add?: (id: string) => void;
};

// What outlives a box: leaving the page and coming back finds what is on its
// way. The box that was open last hears how it ended.
const places = new WeakMap<Outbox, Map<string, Place>>();

function placeOf(outbox: Outbox, name: string): Place {
  const all = places.get(outbox) ?? new Map<string, Place>();
  places.set(outbox, all);
  const one = all.get(name) ?? {};
  all.set(name, one);
  return one;
}

/** Tells of every file and link that the server has taken. */
const telling = (api: Api, added: (id: string) => void): Api => ({
  ...api,
  request: async <T,>(path: string, init?: Parameters<Api["request"]>[1]) => {
    const value = await api.request<T>(path, init);
    if (path === "/attachments/link") added((value as { id: string }).id);
    return value;
  },
  upload: async <T,>(...args: Parameters<Api["upload"]>) => {
    const value = await api.upload<T>(...args);
    added((value as { id: string }).id);
    return value;
  },
});

export function TalkBox(props: TalkBoxProps) {
  // Another place is another box: its own files, error and sending.
  return <Box key={props.place} {...props} />;
}

function Box({
  place,
  label,
  placeholder,
  attachTo,
  inApp,
  loose = false,
  working,
  onStop,
  onSend,
  before: mayGo,
}: TalkBoxProps) {
  const { me } = useParts();
  const { api, outbox, connection } = useSession();
  const draft = useDraft(me.person.id, place, empty);
  const here = placeOf(outbox, place);
  const watched = useMemo(
    () => telling(api, (id) => placeOf(outbox, place).add?.(id)),
    [api, outbox, place],
  );
  const halt = working?.onStop ?? onStop;
  const files = useFiles(watched, attachTo.kind, attachTo.id);
  const [error, setError] = useState<string>();
  const [said, setSaid] = useState("");
  const [, redraw] = useState(0);
  const waiting = useSyncExternalStore(outbox.subscribe, outbox.size);
  const ownFiles = attachTo.kind === "person";

  // Also written to after the box is gone, so it is kept up to date by hand.
  const latest = useRef(draft.value);
  latest.current = draft.value;
  const write = (next: Draft) => {
    latest.current = tidy(next);
    draft.change(latest.current);
  };

  /** After the answer. What was written or added meanwhile stays. */
  const settle = (sent: Sent, accepted: boolean) => {
    const { sending: _, ...now } = latest.current;
    if (!accepted) return write(now);
    write({
      ...now,
      text: now.text === sent.text ? "" : now.text,
      files: (now.files ?? []).filter((id) => !sent.files.includes(id)),
    });
    files.reload();
  };

  const way = wayOf(me, draft.value.way, loose);
  // Kept only when it differs, so that an untouched box leaves no draft.
  const choose = ({ mode, ...rest }: MessageWay) =>
    write({
      ...latest.current,
      way: { ...rest, ...(mode !== "ask_first" && mode && { mode }) },
    });

  // Without a server it waits. Alone it goes on without a network.
  const offline = connection.wait !== undefined;

  // Of what the server has, only what was added here. Plus what is on its way.
  const inBox = files.files.filter(
    (f) =>
      f.progress !== undefined ||
      f.forAgent === undefined ||
      draft.value.files?.includes(f.id),
  );
  const arrived = inBox.filter(
    (f) => f.progress === undefined && f.forAgent !== undefined,
  );

  // Handed over before the app was closed: the outbox sends it.
  const before = here.end ? undefined : draft.value.sending;
  const sending = !!here.end || (!!before && waiting > 0);

  const end = (sent: Sent, wrong: Failed) => {
    here.end = undefined;
    if (wrong) setError(plain(wrong.reason));
    settle(sent, !wrong);
    redraw((n) => n + 1);
  };

  useEffect(() => {
    here.add = (id) => {
      const now = latest.current;
      write({ ...now, files: [...(now.files ?? []), id] });
      files.reload();
    };
    const sent = draft.value.sending;
    if (here.end && sent) here.end = (wrong) => end(sent, wrong);
    if (before && waiting === 0) {
      const text = before.text.trim();
      const refused = outbox.wasRefused((body) => (body.text ?? "") === text);
      if (refused)
        setError("This was not sent. Look at it, and send it again.");
      settle(before, !refused);
    }
  });

  const asking = useRef(false);
  const send = () => {
    if (!mayGo) return deliver();
    if (sending || asking.current) return;
    asking.current = true;
    void mayGo().then((yes) => {
      asking.current = false;
      if (yes) deliver();
    });
  };
  const deliver = () => {
    if (sending) return;
    // The newest, also after a question before sending.
    const now = latest.current;
    const text = now.text.trim();
    if (!text && !ownFiles) {
      setError("Write something to go with the file.");
      return;
    }
    setError(undefined);
    const sent = { text: now.text, files: arrived.map((f) => f.id) };
    here.end = (wrong) => end(sent, wrong);
    const answer = onSend({
      text,
      way,
      attachmentIds: ownFiles ? sent.files : [],
    });
    // Marked only now, when the outbox has written it down.
    write({ ...latest.current, sending: sent });
    answer.then(
      () => here.end?.(undefined),
      (reason) => here.end?.({ reason }),
    );
  };

  const wrong = error ?? files.error;

  return (
    <div>
      <MessageBox
        label={label}
        {...(placeholder && { placeholder })}
        value={draft.value.text}
        onValueChange={(text) => {
          setError(undefined);
          write({ ...latest.current, text });
        }}
        onSend={send}
        busy={!!working || sending}
        busyText={working?.text ?? (sending ? "Sending…" : "")}
        {...(halt && { onStop: halt })}
        onShiftTab={() => {
          const mode = nextMode(way.mode, loose);
          choose({ ...way, ...(mode && { mode }) });
          setSaid(`Mode: ${modeLabel(mode)}`);
        }}
        said={said}
        offline={offline}
        {...(wrong && { error: wrong })}
        attachments={inBox.map((f) => ({
          id: f.id,
          name: f.name,
          ...(f.progress !== undefined
            ? { state: "uploading" as const }
            : f.error && {
                state: "failed" as const,
                error: f.error,
                retry: !!f.retry,
              }),
        }))}
        {...(files.onFiles && { onFiles: files.onFiles })}
        {...(files.onLink && { onLink: files.onLink })}
        onRemove={(id) => {
          write({
            ...latest.current,
            files: (latest.current.files ?? []).filter((one) => one !== id),
          });
          files.onRemove?.(id);
        }}
        onRetry={(id) => files.onRetry?.(id)}
        place={inApp}
        options={<Options way={way} loose={loose} onChange={choose} />}
      />
      {!draft.kept && <NotSaved onRetry={() => write(latest.current)} />}
    </div>
  );
}
