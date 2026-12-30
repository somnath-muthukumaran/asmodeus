// What is attached to an item, and what is on its way there. The server decides
// who may see and change it.
import type { AttachedTo, Attachment } from "@asmodeus/contracts";
import type { AttachedFile, FilesProps } from "@asmodeus/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Api, ApiError } from "../app/api.ts";

const limit = 25 * 1024 * 1024;
/** Milliseconds after which the server has finished with a stopped file. */
const late = 1000;
const tooLarge =
  "This file is larger than 25 MB. Attach a smaller one, or a link to it.";

type OnItsWay = AttachedFile & { file: File; stop?: AbortController };

const kinds: Record<string, string> = {
  pdf: "PDF",
  csv: "Spreadsheet",
  xls: "Spreadsheet",
  xlsx: "Spreadsheet",
  ods: "Spreadsheet",
  doc: "Document",
  docx: "Document",
  odt: "Document",
  md: "Document",
  txt: "Document",
  png: "Image",
  jpg: "Image",
  jpeg: "Image",
  gif: "Image",
  svg: "Image",
  webp: "Image",
  heic: "Image",
};

const sizeOf = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const kindOf = (name: string) =>
  kinds[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "File";

const items: Record<string, string> = {
  idea: "Idea",
  ticket: "Ticket",
  release: "Release",
};

function shown(one: Attachment, error?: string): AttachedFile {
  const note =
    one.kind === "file"
      ? `${kindOf(one.name)} · ${sizeOf(one.size ?? 0)}`
      : one.kind === "link"
        ? "Web address"
        : (items[one.target?.kind ?? ""] ?? "Item");
  return {
    id: one.id,
    name: one.name,
    kind: one.kind,
    note,
    forAgent: one.forAgent,
    ...(error && { error }),
  };
}

/** What a person reads when it did not work. */
const words = (reason: unknown) =>
  reason instanceof ApiError
    ? reason.message
    : "The server does not answer. Try again.";

export type ItemFiles = {
  [K in Exclude<keyof FilesProps, "offline">]-?: NonNullable<FilesProps[K]>;
} & {
  /** Undefined until the list is there. */
  loaded: boolean;
  error?: string | undefined;
  reload: () => void;
  /** Something has not arrived yet, so the page should not send. */
  busy: boolean;
};

export function useFiles(api: Api, kind: AttachedTo, id: string): ItemFiles {
  const [kept, setKept] = useState<Attachment[]>();
  const [sending, setSending] = useState<OnItsWay[]>([]);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const made = useRef(0);
  const known = useRef(kept);
  known.current = kept;
  const item = `itemKind=${kind}&itemId=${encodeURIComponent(id)}`;
  // Answers for an item that is no longer shown are dropped.
  const here = useRef(item);
  here.current = item;

  const reload = useCallback(async () => {
    try {
      const list = await api.request<Attachment[]>(`/attachments?${item}`);
      if (here.current !== item) return;
      setKept(list);
      setError(undefined);
    } catch (reason) {
      if (here.current === item) setError(words(reason));
    }
  }, [api, item]);

  useEffect(() => {
    setKept(undefined);
    // A file that is on its way to the item before goes on, and arrives there.
    setSending([]);
    setWrong({});
    setError(undefined);
    void reload();
  }, [reload]);

  /** Adds it, or puts it in place of the same one. */
  const keep = (one: Attachment) =>
    setKept((all = []) =>
      all.some((other) => other.id === one.id)
        ? all.map((other) => (other.id === one.id ? one : other))
        : [...all, one],
    );
  const change = (key: string, part?: Partial<OnItsWay>) =>
    setSending((all) =>
      part
        ? all.map((one) => (one.id === key ? { ...one, ...part } : one))
        : all.filter((one) => one.id !== key),
    );
  const say = (key: string, text?: string) =>
    setWrong(({ [key]: _, ...rest }) =>
      text ? { ...rest, [key]: text } : rest,
    );

  const send = async ({ id: key, file }: OnItsWay) => {
    const stop = new AbortController();
    const query = `${item}&name=${encodeURIComponent(file.name)}&forAgent=true`;
    change(key, { stop, progress: 0, forAgent: true, retry: false, error: "" });
    try {
      const one = await api.upload<Attachment>(
        `/attachments?${query}`,
        file,
        (progress) => change(key, { progress }),
        stop.signal,
      );
      if (here.current !== item) return;
      change(key);
      keep(one);
    } catch (reason) {
      if (stop.signal.aborted) return;
      setSending((all) =>
        all.map((one) => {
          if (one.id !== key) return one;
          const { progress, stop, forAgent, ...rest } = one;
          return { ...rest, retry: true, error: words(reason) };
        }),
      );
    }
  };

  // The last byte may have gone just before the stop. Then the server keeps a
  // file that nobody wants and that an agent could read.
  const takeBack = async (file: File) => {
    const before = new Set(known.current?.map((one) => one.id));
    await new Promise((done) => setTimeout(done, late));
    try {
      const list = await api.request<Attachment[]>(`/attachments?${item}`);
      for (const one of list) {
        const isIt = one.name === file.name && one.size === file.size;
        if (isIt && !before.has(one.id)) {
          await api.request(`/attachments/${one.id}`, { method: "DELETE" });
        }
      }
    } catch {
      // The next look at the list shows it, with its button to remove it.
    }
    if (here.current === item) void reload();
  };

  return {
    files: [
      ...(kept ?? []).map((one) => shown(one, wrong[one.id])),
      ...sending,
    ],
    loaded: kept !== undefined,
    error,
    reload: () => void reload(),
    busy: sending.some((one) => one.progress !== undefined),
    onFiles: (files) => {
      const next = files.map((file): OnItsWay => {
        made.current += 1;
        const one = {
          id: `new-${made.current}`,
          name: file.name,
          kind: "file" as const,
          file,
        };
        return file.size > limit ? { ...one, error: tooLarge } : one;
      });
      setSending((all) => [...all, ...next]);
      for (const one of next) if (!one.error) void send(one);
    },
    onRetry: (key) => {
      const one = sending.find((other) => other.id === key);
      if (one) void send(one);
    },
    onLink: async (link) => {
      try {
        const one = await api.request<Attachment>("/attachments/link", {
          method: "POST",
          body: { itemKind: kind, itemId: id, link, forAgent: true },
        });
        if (here.current === item) keep(one);
        return undefined;
      } catch (reason) {
        return words(reason);
      }
    },
    onForAgent: async (key, forAgent) => {
      // Shown only when the server has kept it: it is about what an agent reads.
      try {
        keep(
          await api.request<Attachment>(`/attachments/${key}`, {
            method: "PATCH",
            body: { forAgent },
          }),
        );
        say(key);
      } catch (reason) {
        say(key, words(reason));
      }
    },
    onRemove: async (key) => {
      const one = sending.find((other) => other.id === key);
      if (one) {
        one.stop?.abort();
        change(key);
        if (one.stop) void takeBack(one.file);
        return;
      }
      try {
        await api.request(`/attachments/${key}`, { method: "DELETE" });
      } catch (reason) {
        // Somebody else removed it already.
        if (!(reason instanceof ApiError && reason.code === "not_found")) {
          say(key, words(reason));
          return;
        }
      }
      setKept((all) => all?.filter((other) => other.id !== key));
    },
  };
}
