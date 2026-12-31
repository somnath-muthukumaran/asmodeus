// Takes one wish the whole way, from a sentence to main, without a page.
//   pnpm ticket connect <folder> --about <file>
//   pnpm ticket new "The button says Go. It should say Say hello."
//     [--as quick_fix | exact | batch | clear_change]
//   pnpm ticket go | show | try | yes | no "what is wrong"   [--ticket TST-1]
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { CostEstimate, Decision, Idea, Ticket } from "@asmodeus/contracts";
import { createApps } from "../app/run.ts";
import { nodeFolder } from "../computer.ts";
import { createGit } from "../jobs/git.ts";
import { createTools } from "../jobs/index.ts";
import { asker, textsNow } from "../samples/ask.ts";
import { read } from "../samples/sorting.ts";
import {
  connect,
  type Engine,
  readJson,
  startEngine,
  writeJson,
} from "./engine.ts";
import {
  cardsOf,
  costOf,
  costText,
  estimateText,
  follow,
  type Item,
  overIn,
  type Seen,
  sameAs,
  seenIn,
  ticketsOf,
} from "./follow.ts";

const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter((one) => one !== "--"),
  allowPositionals: true,
  options: {
    data: { type: "string" },
    about: { type: "string" },
    point: { type: "string", multiple: true },
    where: { type: "string" },
    check: { type: "string" },
    ticket: { type: "string" },
    /** Reads the wish as another kind. */
    as: { type: "string" },
    yes: { type: "boolean", default: false },
  },
});
/** What becomes one ticket. */
const small = ["quick_fix", "exact", "batch"] as const;
const [what, ...words] = positionals;
const from = (path: string) =>
  resolve(process.env.INIT_CWD ?? process.cwd(), path);
const data = values.data
  ? from(values.data)
  : (process.env.ASMODEUS_TICKETS ??
    resolve(
      fileURLToPath(
        new URL("../../../../../asmodeus-tickets", import.meta.url),
      ),
      "data",
    ));
const say = (text: string) =>
  console.log(`${new Date().toTimeString().slice(0, 8)}  ${text}`);
const file = (name: string) => join(data, name);
const wishes = async () =>
  existsSync(file("wishes.json")) ? readJson<Item[]>(file("wishes.json")) : [];
const seen = async (): Promise<Record<string, Seen>> =>
  existsSync(file("seen.json")) ? readJson(file("seen.json")) : {};
const halt = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => halt.abort());

async function agreed(question: string) {
  if (values.yes) return true;
  const lines = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await lines.question(`${question} [y/N] `, {
      signal: halt.signal,
    });
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    lines.close();
  }
}

/** Sorts a message with the built-in instructions, in a closed space. */
async function sorted(message: string) {
  const known = await readJson<{ sorting: { tool: string; model: string } }>(
    file("models.json"),
  );
  const { tools, providers } = createTools({
    data: file("sorting"),
    env: process.env,
  });
  const { tool, model } = known.sorting as Parameters<
    ReturnType<typeof asker>
  >[0];
  if (!(await providers.mayWork(tool))) {
    say(`Checking ${tool} before it gets work.`);
    const state = await providers.check(tool);
    if (state.state !== "works")
      throw new Error(`${tool} cannot be used: ${JSON.stringify(state)}`);
  }
  const texts = await textsNow();
  const { text, effort, size } = texts.sorting as (typeof texts)[string];
  const dir = await mkdtemp(join(file("sorting"), "message-"));
  try {
    for (const one of ["folder", "home"])
      await mkdir(join(dir, one), { mode: 0o700 });
    const { text: answer } = await asker(tools)({ tool, model }).ask({
      text: `${text}\n\n# The message\n${message}`,
      folder: join(dir, "folder"),
      home: join(dir, "home"),
      readOnly: [],
      tools: false,
      size,
      effort,
      signal: AbortSignal.any([halt.signal, AbortSignal.timeout(180_000)]),
    });
    const found = read(answer);
    if (!found) throw new Error("The message could not be sorted.");
    return found;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The wish that is meant: the one named, or the only one that is not over. */
async function meant(engine: Engine): Promise<Item> {
  const open: { item: Item; numbers: string[] }[] = [];
  for (const item of await wishes()) {
    const tickets = await ticketsOf(engine, item);
    const numbers = tickets.map((t) => t.number);
    if (values.ticket && numbers.includes(values.ticket)) return item;
    if (!tickets.length || !tickets.every(overIn)) open.push({ item, numbers });
  }
  if (values.ticket) throw new Error(`There is no ticket ${values.ticket}.`);
  const [one, ...more] = open;
  if (!one) throw new Error("Nothing is open.");
  if (more.length)
    throw new Error(
      `Say which one with --ticket: ${open.flatMap((o) => o.numbers).join(", ")}.`,
    );
  return one.item;
}

async function priceOf(engine: Engine, item: Item) {
  return estimateText(
    await engine.ask<CostEstimate>(
      `/costs/estimate?itemKind=${item.kind}&itemId=${item.id}`,
    ),
  );
}

function showCard(card: Decision) {
  console.log(`\n${card.question}\n${card.reason}`);
  for (const { what, result } of card.tried ?? [])
    console.log(`- Tried: ${what}${result ? `. ${result}` : ""}`);
  for (const fact of card.facts) console.log(`- ${fact}`);
  if (card.notReadyBecause) console.log(`Not ready: ${card.notReadyBecause}`);
  if (card.options)
    for (const { key, text } of card.options) console.log(`  ${key}: ${text}`);
  console.log(`Yes: ${card.afterYes}\nNo: ${card.afterNo}\n`);
}

async function show(engine: Engine, item: Item) {
  for (const t of await ticketsOf(engine, item)) {
    if (t.state === "cancelled") continue;
    const risks = t.risks.length ? `risky: ${t.risks.join(", ")}` : "";
    const more = [t.state, t.size && `size ${t.size}`, risks].filter(Boolean);
    console.log(`\n${t.number} ${t.title}: ${more.join(", ")}`);
    for (const r of t.repositories)
      if (r.commit) console.log(`  ${r.branch} ${r.commit.slice(0, 10)}`);
  }
  const { sum, groups } = await costOf(engine, item);
  console.log(`Cost so far: ${costText(sum)}`);
  for (const g of groups) console.log(`  ${g.key}: ${costText(g.sum)}`);
  const cards = await cardsOf(engine, item);
  for (const card of cards) {
    showCard(card);
    if (card.kind === "plan_price")
      console.log(`${await priceOf(engine, item)}\n`);
    const name =
      (await ticketsOf(engine, item)).find((t) => t.id === card.itemId)
        ?.number ?? "";
    const which = name ? ` --ticket ${name}` : "";
    if (card.kind === "accept")
      console.log(
        `Try it: pnpm ticket try${which}\nThen:   pnpm ticket yes${which}\nor:     pnpm ticket no${which} "what is wrong"`,
      );
    else {
      // This is all there is to see of it.
      await writeJson(file("seen.json"), {
        ...(await seen()),
        [card.id]: seenIn(card),
      });
      console.log(`Answer: pnpm ticket yes${which}`);
    }
  }
}

const onward = async (engine: Engine, item: Item) => {
  await Promise.race([
    follow(engine, item, say, { signal: halt.signal }),
    engine.broken,
  ]);
  await show(engine, item);
};

async function withEngine(work: boolean, act: (e: Engine) => Promise<void>) {
  const engine = await startEngine(data, { work, log: say });
  engine.broken.catch(() => {});
  try {
    await act(engine);
  } finally {
    await engine.close();
  }
}

async function start(message: string) {
  if (!message) throw new Error("Say what you want.");
  say("Reading what you want.");
  const found = await sorted(message);
  for (const w of found) {
    const risks = w.risks.length ? ` Risky: ${w.risks.join(", ")}.` : "";
    say(
      `Understood as ${w.kind.replaceAll("_", " ")}: ${w.understood}${risks}`,
    );
    if (!w.sure && w.question) say(w.question);
  }
  const [wish] = found;
  if (found.length > 1 || !wish?.sure)
    throw new Error("Say one wish at a time, and so that it is clear.");
  const kind = values.as ?? wish.kind;
  const quick = small.find((one) => one === kind);
  if (!quick && kind !== "clear_change")
    throw new Error(
      "This command takes a quick fix, the same change in many places, or a clear change.",
    );
  await withEngine(true, async (engine) => {
    const note = {
      text: message,
      where: values.where ?? "Not named. See the text.",
      howToCheck:
        values.check ?? "Open the app and look at what the text names.",
      ...(values.point && !quick ? { points: values.point } : {}),
    };
    const about = { appId: engine.known.app, title: wish.understood, note };
    const made = quick
      ? await engine.ask<Ticket>("/tickets", {
          ...about,
          kind: "feature",
          path: quick,
        })
      : await engine.ask<Idea>("/ideas", { ...about, path: "clear_change" });
    const item: Item = { kind: quick ? "ticket" : "idea", id: made.id };
    const price = await priceOf(engine, item);
    if (!(await agreed(`${price} Start?`))) {
      await engine.command("cancel", { itemKind: item.kind, itemId: item.id });
      say("Nothing was started.");
      return;
    }
    say(price);
    await writeJson(file("wishes.json"), [...(await wishes()), item]);
    await engine.command("start", { itemKind: item.kind, itemId: item.id });
    await onward(engine, item);
  });
}

/** Opens exactly what the card asks about, in a closed space. */
async function tryIt() {
  let card: Decision | undefined;
  let ticket: Ticket | undefined;
  let known: Engine["known"] | undefined;
  await withEngine(false, async (engine) => {
    const item = await meant(engine);
    const tickets = await ticketsOf(engine, item);
    card = (await cardsOf(engine, item)).find(
      (c) =>
        c.kind === "accept" &&
        (!values.ticket ||
          tickets.some((t) => t.id === c.itemId && t.number === values.ticket)),
    );
    ticket = tickets.find((t) => t.id === card?.itemId);
    known = engine.known;
  });
  const commit = card?.commits[0]?.commit;
  if (!card || !ticket || !known || !commit)
    throw new Error("Nothing waits to be tried yet. See: pnpm ticket show");
  const place = file("try");
  await mkdir(join(place, "folders"), { recursive: true, mode: 0o700 });
  const at = await mkdtemp(join(place, "folders", "t-"));
  await createGit({ data: file("runner") }).checkOut(
    known.repository,
    commit,
    join(at, known.name),
    join(at, "index"),
  );
  say(`Starting ${ticket.number} ${ticket.title}. It installs first.`);
  const running = await createApps({
    data: place,
    env: process.env,
    toolchains: [await nodeFolder()],
  }).open({
    recipe: known.recipe,
    folders: { [known.repository]: join(at, known.name) },
    signal: halt.signal,
  });
  try {
    if (!running.address) throw new Error("The app has no address to open.");
    await writeJson(file("seen.json"), {
      ...(await seen()),
      [card.id]: seenIn(card),
    });
    console.log(
      `\nOpen ${running.address}\nOthers on the same network may reach it while it runs.\nEnd it with Ctrl-C. Then: pnpm ticket yes --ticket ${ticket.number}\nor:                      pnpm ticket no --ticket ${ticket.number} "what is wrong"\n`,
    );
    if (!halt.signal.aborted)
      await new Promise((done) =>
        halt.signal.addEventListener("abort", done, { once: true }),
      );
  } finally {
    await running.stop();
    await rm(at, { recursive: true, force: true });
  }
}

async function answer(yes: boolean, text: string) {
  if (!yes && !text) throw new Error("Say what is wrong.");
  await withEngine(true, async (engine) => {
    const item = await meant(engine);
    const cards = await cardsOf(engine, item);
    const named = (await ticketsOf(engine, item)).find(
      (t) => t.number === values.ticket,
    );
    const mine = cards.filter((c) => !named || c.itemId === named.id);
    const [card, ...more] = mine.length ? mine : cards;
    if (!card) throw new Error("Nothing waits for an answer.");
    if (more.length) throw new Error("Several cards wait. Name the ticket.");
    // Only what the person has seen can be decided.
    if (!sameAs(card, (await seen())[card.id]))
      throw new Error(
        card.kind === "accept"
          ? "Open it first: pnpm ticket try"
          : "Look at it first: pnpm ticket show",
      );
    const { decisionId, versions, commits } = seenIn(card);
    const about = { decisionId, versions, commits };
    if (yes) {
      const chosen = card.options ? text : "yes";
      await engine.command("decide", {
        ...about,
        answer: chosen,
        note: (!card.options && text) || "Nobody else works here.",
      });
    } else await engine.command("send-back", { ...about, note: text });
    // Nobody waits here to take it back.
    await engine.command("start-now", { decisionId });
    await onward(engine, item);
  });
}

const text = words.join(" ").trim();
try {
  await mkdir(data, { recursive: true, mode: 0o700 });
  if (what === "connect" && words[0] && values.about) {
    await connect(data, from(words[0]), from(values.about));
    const { sorting } = await readJson<{ sorting: unknown }>(
      from(values.about),
    );
    await writeJson(file("models.json"), { sorting });
    say("Connected.");
  } else if (what === "new") await start(text);
  else if (what === "go")
    await withEngine(true, async (e) => onward(e, await meant(e)));
  else if (what === "show")
    await withEngine(false, async (e) => show(e, await meant(e)));
  else if (what === "try") await tryIt();
  else if (what === "yes" || what === "no") await answer(what === "yes", text);
  else throw new Error("Use: pnpm ticket new | go | show | try | yes | no");
  process.exit(0);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
