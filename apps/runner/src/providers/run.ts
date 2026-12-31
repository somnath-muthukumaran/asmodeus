// One run: a tool, one chat, turn after turn until it is closed.
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { planWindows } from "../runs/handoff/windows.ts";
import { type Daemon, startDaemon } from "./daemon.ts";
import { below, childrenOf, kill } from "./processes.ts";
import { connectService, type Service, type ServiceEvent } from "./service.ts";
import { prepareHome, rewriteArgs, toolEnv } from "./settings.ts";
import { createStartProgram, type StartProgram } from "./start-program.ts";
import type {
  Context,
  Ended,
  Launch,
  Run,
  RunPlace,
  StartOptions,
  Step,
  StepBody,
  ToolKey,
  Usage,
} from "./types.ts";
import { createMeter } from "./usage.ts";

export interface Surroundings {
  /** The runner's data folder. */
  data: string;
  launch: Launch;
  /** Called when nothing of a run is needed any more, before its home goes. */
  ended?: (run: RunPlace) => Promise<void>;
  env: NodeJS.ProcessEnv;
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export interface Connection {
  service: Service;
  daemon: Daemon;
  program: StartProgram;
  close(): Promise<void>;
}

/** The service for one run, ready to take a chat. */
export async function connectRun(
  around: Surroundings,
  tool: ToolKey,
  asked: RunPlace,
  emit: (event: ServiceEvent) => void,
  options: Pick<StartOptions, "permit" | "noTools" | "reads"> = {},
): Promise<Connection> {
  const { permit, noTools } = options;
  await prepareHome(tool, asked.home, asked.folder, options);
  const dir = join(around.data, "runs", asked.id);
  const place: RunPlace =
    tool === "opencode"
      ? { ...asked, plugin: join(dir, "service", "runtime", "opencode") }
      : asked;
  let program: StartProgram | undefined;
  let daemon: Daemon | undefined;
  const close = async () => {
    try {
      await daemon?.stop();
      program?.close();
      await rm(dir, { recursive: true, force: true });
    } finally {
      await around.ended?.(place);
    }
  };
  try {
    if (place.plugin)
      await mkdir(place.plugin, { recursive: true, mode: 0o700 });
    // A start that would be refused starts nothing at all.
    await around.launch(
      tool,
      place,
      rewriteArgs(tool, ["--version"]),
      toolEnv(tool, around.env, place.home),
    );
    await mkdir(dir, { recursive: true, mode: 0o700 });
    program = await createStartProgram({
      dir,
      tool,
      run: place,
      launch: around.launch,
      ...(noTools ? { noTools } : {}),
    });
    daemon = await startDaemon({
      tool,
      dir,
      startProgram: program.path,
      env: around.env,
    });
    const started = daemon;
    const service = await connectService(started, tool, emit, permit);
    return {
      service,
      daemon: started,
      program,
      async close() {
        await service.close().catch(() => {});
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function startRun(
  around: Surroundings,
  options: StartOptions,
): Promise<Run> {
  const { tool, folder, home } = options;
  const id = randomUUID();
  const steps: Step[] = [];
  const listeners = new Set<(step: Step) => void>();
  const meter = createMeter({
    tool,
    model: options.model,
    size: options.size,
    coveredByPlan: options.coveredByPlan ?? false,
  });
  let connection: Connection | undefined;
  let context: Context | undefined;
  let windows: Usage["windows"];
  let finished: Promise<Ended>;
  let resolve: (ended: Ended) => void;
  let running = false;
  let closed = false;
  let sent = false;
  // Processes that were there before the turn: they are not its commands.
  let before: number[] = [];

  const newTurn = () => {
    running = true;
    finished = new Promise((done) => {
      resolve = done;
    });
  };
  const push = (body: StepBody) => {
    const step = { ...body, cursor: steps.length + 1 };
    steps.push(step);
    for (const listener of listeners) listener(step);
  };
  const end = (ended: Ended) => {
    if (!running) return;
    running = false;
    if (ended.reason) push({ type: "error", message: ended.reason });
    push({ type: "end", outcome: ended.outcome });
    resolve(ended);
  };

  // One thing after the other, so that steps keep their order.
  let queue: Promise<unknown> = Promise.resolve();
  const next = <T>(work: () => Promise<T>): Promise<T> => {
    const done = queue.then(work);
    queue = done.catch(() => {});
    return done;
  };
  const pull = async (turnEnded = false) => {
    const news = (await connection?.service.news(turnEnded)) ?? [];
    for (const body of news) push(body);
  };
  // A tool may name the end of a turn once more, after a stop, or end a turn
  // that nobody asked for. Neither is the end of the turn that runs by then.
  const over = new Set<string>();
  const counted = new Set<string>();
  const emit = (event: ServiceEvent) => {
    if (event.type === "turnStart") {
      if (!running && event.turn) over.add(event.turn);
      return;
    }
    next(async () => {
      if (event.type !== "question" && event.type !== "moved") {
        const used = event.counts?.contextWindowUsedTokens;
        const window = event.counts?.contextWindowMaxTokens;
        if (used) context = { used, ...(window ? { window } : {}) };
      }
      if (event.type === "usage") meter.update(event.counts);
      else if (event.type === "question") {
        await pull();
        push({ type: "question", text: event.text });
      } else if (event.type === "moved") {
        // After a stop a tool may still say something. It comes with the next
        // turn, so that the end stays the last step of this one.
        if (running) await pull();
      } else {
        const { turn, counts } = event;
        // What it cost counts all the same, and once.
        if (counts && !(turn && counted.has(turn))) {
          meter.turnEnd(counts);
          if (turn) counted.add(turn);
        }
        if (!running || (turn && over.has(turn))) return;
        if (turn) over.add(turn);
        await pull(true);
        if (tool === "codex")
          windows = await planWindows(home).catch(() => undefined);
        const reason = connection?.program.failure() ?? event.reason;
        end({
          outcome: event.outcome,
          ...(reason && event.outcome === "failed" ? { reason } : {}),
        });
      }
    }).catch(() => {});
  };

  // What the tool itself has started. The tool is below its start program.
  const commands = () => {
    if (!connection) return [];
    let tools = childrenOf(connection.program.pids());
    for (let i = 0; i < connection.program.levels(); i++)
      tools = childrenOf(tools);
    return below(tools);
  };

  /** A task was given to a tool that could be started. */
  const note = () => {
    const program = connection?.program;
    if (sent && program && !program.failure() && program.pids().length > 0)
      meter.started();
  };

  const fail = (error: unknown) =>
    end({
      outcome: "failed",
      reason: connection?.program.failure() ?? reasonOf(error),
    });

  const usage = (): Usage | undefined => {
    note();
    const used = meter.result();
    return used && windows?.length ? { ...used, windows } : used;
  };

  const send = async (text: string) => {
    if (closed || !connection) throw new Error("This run has ended.");
    if (running) throw new Error("A turn is still running.");
    newTurn();
    before = commands();
    sent = true;
    await connection.service.send(text).catch(fail);
    note();
  };

  const close = async () => {
    if (closed) return;
    closed = true;
    note();
    await connection?.close();
    end({ outcome: "stopped" });
  };

  newTurn();
  try {
    connection = await connectRun(
      around,
      tool,
      { id, folder, home },
      emit,
      options,
    );
    connection.daemon.exited.then(() => {
      if (!closed) end({ outcome: "failed", reason: "The service ended." });
    });
    await connection.service.open({
      folder,
      model: options.model,
      ...(options.effort ? { effort: options.effort } : {}),
    });
    running = false;
    await send(options.text);
  } catch (error) {
    running = true;
    fail(error);
    note();
    await connection?.close();
    connection = undefined;
  }

  return {
    id,
    send,
    close,
    async stop() {
      if (!running || !connection) return;
      // Looked up before the stop: a command whose parent ends is lost sight of.
      const own = commands().filter((pid) => !before.includes(pid));
      await connection.service.cancel();
      await finished;
      // Some tools leave a program they put in the background.
      kill(own);
    },
    async steps(after = 0) {
      if (running) await next(() => pull());
      return steps.slice(after);
    },
    onStep(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    saying() {
      const from = steps.findLastIndex((step) => step.type === "end") + 1;
      return [
        ...steps
          .slice(from)
          .flatMap((step) => (step.type === "text" ? [step.text] : [])),
        connection?.service.unfinished() ?? "",
      ].join("\n");
    },
    usage,
    async change(model) {
      if (closed || !connection) throw new Error("This run has ended.");
      if (running) throw new Error("A turn is still running.");
      await connection.service.change(model);
      const before = usage();
      meter.change(model);
      return before;
    },
    context: () => context,
    get finished() {
      return finished;
    },
    async reconnect() {
      await next(async () => {
        await connection?.service.reconnect();
        await pull();
      });
    },
  };
}
