// Keeps the signed documents of ideas as files on the main branch of the
// repository that an app chose for them. A file that a person changed there is
// never written over: the server hears what stands in it.

import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { FiledDocument, Repository } from "@asmodeus/contracts";
import type { MessageClient } from "../chat/client.ts";
import { createGit, NeedsPerson } from "../jobs/git.ts";
import { Away, Refused } from "../jobs/server.ts";
import { idOf } from "./read.ts";

const print = (text: string) => createHash("sha256").update(text).digest("hex");

type Server = Pick<
  MessageClient,
  "filedDocuments" | "reportFiled" | "repository"
>;

export function createFiler(options: {
  data: string;
  path?: string;
  server: Server;
}) {
  const { data, path, server } = options;
  const git = createGit({ data, ...(path ? { path } : {}) });

  /** Brings one file and its document together, and says what stands there now. */
  const file = async (one: FiledDocument, repository: Repository) => {
    const { place, mainBranch } = repository;
    const source = { id: idOf(place), place, mainBranch, protectedFiles: [] };
    const main = await git.main(source);
    const there = await git.read(source.id, main, one.file);
    if (there === one.content)
      return print(there) === one.filed ? undefined : there;
    if (there === undefined) {
      // Somebody took the file away. That is theirs to do.
      if (one.filed) return undefined;
    } else if (print(there) !== one.filed) return there;
    // A link or a folder in its place would lead somewhere else.
    if (!(await git.slot(source.id, main, one.file))) return undefined;
    const job = `file-${one.documentId}`;
    const { old, planned } = await git.addFile(
      source,
      job,
      one.file,
      one.content,
      `docs: ${one.title.replace(/\s+/g, " ")}\n`,
    );
    if (old !== main) return undefined;
    const moved = await git.moveMain(source, job, old, planned);
    return moved === "moved" ? one.content : undefined;
  };

  /** Looks once at all documents. What does not work now is tried next time. */
  return async (signal?: AbortSignal) => {
    const problems: string[] = [];
    for (const one of await server.filedDocuments()) {
      if (signal?.aborted) break;
      try {
        const now = await file(one, await server.repository(one.repositoryId));
        if (now !== undefined)
          await server.reportFiled({
            files: [{ documentId: one.documentId, content: now }],
          });
      } catch (error) {
        if (error instanceof Away) throw error;
        problems.push(
          error instanceof NeedsPerson || error instanceof Refused
            ? error.message
            : "A document was not written into its repository.",
        );
      }
    }
    return problems;
  };
}

export function createFiling(
  options: Parameters<typeof createFiler>[0] & {
    log: (text: string) => void;
    every?: number;
  },
) {
  const { log, every = 60_000 } = options;
  const closing = new AbortController();
  const look = createFiler(options);
  const loop = async () => {
    // Said once, not each minute.
    let said = "";
    while (!closing.signal.aborted) {
      const problems = await look(closing.signal).catch(() => []);
      const now = [...new Set(problems)].join("\n");
      if (now && now !== said) log(now);
      said = now;
      await sleep(every, undefined, { signal: closing.signal }).catch(() => {});
    }
  };
  const looping = loop();
  return {
    async close() {
      closing.abort();
      await looping;
    },
  };
}
