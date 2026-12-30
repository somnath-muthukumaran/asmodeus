// Finds which repository calls which: by a described web address, a proto, a
// message or a table that both use. Only code reads the saved files. It can be
// wrong, so a person confirms what it found.
import type { FoundCall, FoundRepository } from "@asmodeus/contracts";
import { git, isSecret } from "./read.ts";

interface Line {
  path: string;
  text: string;
}
type Searched = Pick<FoundRepository, "key" | "name" | "place" | "commit">;

const left = [
  "node_modules",
  "vendor",
  "dist",
  "target",
  "*.lock",
  "*.min.js",
  "*.md",
  "package-lock.json",
  "pnpm-lock.yaml",
];
const without = left.flatMap((one) => [
  `:(exclude,glob)**/${one}`,
  `:(exclude,glob)**/${one}/**`,
]);
const mostLines = 20_000;
const mostNames = 20;

/** The lines of the saved files that fit a pattern. */
async function lines(
  { place, commit }: Searched,
  pattern: string,
  files: string[] = ["."],
): Promise<Line[]> {
  if (!commit) return [];
  const { output } = await git(place, [
    "grep",
    "-I",
    "-z",
    "--no-color",
    "--full-name",
    "-E",
    "-e",
    pattern,
    commit,
    "--",
    ...files,
    ...without,
  ]);
  return output
    .split("\n")
    .slice(0, mostLines)
    .flatMap((line) => {
      const [name, text] = line.split("\0");
      const path = name?.slice(commit.length + 1);
      return path && text !== undefined && !isSecret(path)
        ? [{ path, text: text.slice(0, 1000) }]
        : [];
    });
}

const tests =
  /(^|\/)(tests?|__tests__|spec|testdata|fixtures)\/|[._]test\.|\.spec\./i;
const quoted = (text: string) =>
  [...text.matchAll(/["'`]([^"'`]+)["'`]/g)].map((one) => one[1] as string);
const add = (all: Map<string, Set<string>>, file: string, name: string) =>
  all.set(file, (all.get(file) ?? new Set()).add(name));

// ---- web addresses

const openapiFiles = ["yaml", "yml", "json"].flatMap((end) => [
  `:(glob,icase)**/*openapi*.${end}`,
  `:(glob,icase)**/*swagger*.${end}`,
]);

/** The described addresses of each file, up to the first part that changes. */
async function described(one: Searched) {
  const all = new Map<string, Set<string>>();
  for (const { path, text } of await lines(
    one,
    `^ *["']?/[A-Za-z0-9_./{}-]+["']? *:`,
    openapiFiles,
  )) {
    const address = /^\s*["']?(\/[^"':\s]+)/.exec(text)?.[1];
    const fixed = address?.split("{")[0]?.replace(/\/+$/, "");
    if (fixed && fixed.length > 2) add(all, path, fixed);
  }
  return all;
}

/** Whether a line holds an address, and not only the start of a longer one. */
const holds = (text: string, address: string) =>
  quoted(text).some((one) => {
    const at = one.indexOf(address);
    return at >= 0 && !/[\w-]/.test(one[at + address.length] ?? "");
  });

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

// ---- messages

const sends =
  /\b(publish|emit|produce|send|sendMessage|send_message|convertAndSend|dispatch)\w*\s*\(/i;
const takes =
  /\b(subscribe|consume|listen|on|handle|KafkaListener|RabbitListener|consumer)\w*\s*\(/i;
/** A name such as invoice.paid. One word alone says too little. */
const message = /^[A-Za-z][\w]*([.:/-][A-Za-z][\w]*)+$/;
const fileName = /\.(js|ts|tsx|jsx|css|json|ya?ml|html|py|go|java|rb|sql|txt)$/;

async function messages(one: Searched) {
  const sent = new Map<string, string>();
  const taken = new Set<string>();
  for (const { path, text } of await lines(
    one,
    "(ublish|mit|roduce|end|ispatch|ubscribe|onsume|isten|on|andle|istener)[A-Za-z_]*[ ]*\\(",
  )) {
    if (tests.test(path)) continue;
    const names = quoted(text).filter(
      (name) => message.test(name) && !fileName.test(name),
    );
    for (const name of names) {
      if (sends.test(text)) sent.set(name, sent.get(name) ?? path);
      else if (takes.test(text)) taken.add(name);
    }
  }
  return { sent, taken };
}

// ---- protos

async function protos(one: Searched) {
  const offered = new Map<string, string>();
  const used = new Set<string>();
  const serves = new Set<string>();
  for (const { path, text } of await lines(one, "^ *service +[A-Za-z0-9_]+", [
    ":(glob)**/*.proto",
  ])) {
    const name = /service\s+(\w+)/.exec(text)?.[1];
    if (name) offered.set(name, path);
  }
  for (const { path, text } of await lines(
    one,
    "(Register[A-Za-z0-9_]+Server|add_[A-Za-z0-9_]+Servicer_to_server|[A-Za-z0-9_]+ImplBase|New[A-Za-z0-9_]+Client|[A-Za-z0-9_]+Stub|[A-Za-z0-9_]+Client)[ (.]",
  )) {
    // What was generated from a proto holds both sides.
    if (/(\.pb\.go|_grpc\.py|_pb\.\w+|Grpc\.java)$/.test(path)) continue;
    for (const [, a, b, c] of text.matchAll(
      /Register(\w+)Server\b|add_(\w+)Servicer_to_server|\b(\w+)ImplBase\b/g,
    ))
      serves.add((a ?? b ?? c) as string);
    for (const [, a, b, c] of text.matchAll(
      /\bNew(\w+)Client\b|\b(\w+?)(?:Blocking|Future|Async)?Stub\b|\b(\w+)Client\b/g,
    ))
      used.add((a ?? b ?? c) as string);
  }
  return { offered, used, serves };
}

// ---- tables

async function tables(one: Searched) {
  const made = new Map<string, string>();
  const used = new Set<string>();
  for (const { path, text } of await lines(
    one,
    "([Cc][Rr][Ee][Aa][Tt][Ee] +[Tt][Aa][Bb][Ll][Ee]|FROM|INTO|UPDATE|JOIN|from|into|update|join) +",
  )) {
    if (tests.test(path)) continue;
    const table = '["`]?(?:\\w+["`]?\\.["`]?)?(\\w+)["`]?';
    const make = new RegExp(
      `create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${table}`,
      "i",
    ).exec(text)?.[1];
    if (make) made.set(make.toLowerCase(), path);
    // Other languages have these words too. In a query they come together.
    else if (
      /\b(select\b.*\bfrom|insert\s+into|delete\s+from|update\b.*\bset|join\b.*\bon)\b/i.test(
        text,
      )
    )
      for (const [, name] of text.matchAll(
        new RegExp(`\\b(?:from|into|update|join)\\s+${table}`, "gi"),
      ))
        used.add((name as string).toLowerCase());
  }
  return { made, used };
}

/** Which of these repositories calls which other one, and by what. */
export async function findCalls(found: Searched[]): Promise<FoundCall[]> {
  const all = found.filter((one) => one.commit && one.place.startsWith("/"));
  if (all.length < 2) return [];
  const read = [];
  // One after another: each starts Git a few times.
  for (const one of all)
    read.push({
      one,
      described: await described(one),
      ...(await messages(one)),
      ...(await protos(one)),
      tables: await tables(one),
    });
  type Read = (typeof read)[number];

  const calls: FoundCall[] = [];
  const put = (
    caller: Read,
    called: Read,
    kind: FoundCall["kind"],
    file: string,
    names: string[],
  ) =>
    calls.push({
      caller: caller.one.key,
      called: called.one.key,
      kind,
      file,
      names: names.sort().slice(0, mostNames),
    });

  for (const called of read) {
    const addresses = [...called.described.values()].flatMap((s) => [...s]);
    for (const caller of read) {
      if (caller === called) continue;
      if (addresses.length) {
        const written = (await lines(caller.one, "[\"'`][^\"'`]*/")).filter(
          ({ path }) => !tests.test(path) && !caller.described.has(path),
        );
        // Its own addresses are no calls.
        const own = new Set(
          [...caller.described.values()].flatMap((s) => [...s]),
        );
        const used = addresses.filter(
          (address) =>
            !own.has(address) &&
            written.some(({ text }) => holds(text, address)),
        );
        const name = plain(called.one.name);
        const named =
          name.length > 3 &&
          (
            await lines(caller.one, "(https?://|_URL|_ADDR|_HOST|Url|url:)")
          ).some(({ text }) => plain(text).includes(name));
        // One common address alone, such as /users, says too little.
        if (used.length && (named || used.length > 1 || addresses.length === 1))
          for (const [file, those] of called.described) {
            if (used.some((address) => those.has(address)))
              put(caller, called, "openapi", file, []);
          }
      }
      const heard = [...called.sent].filter(([name]) => caller.taken.has(name));
      if (heard[0])
        put(
          caller,
          called,
          "events",
          heard[0][1],
          heard.map(([name]) => name),
        );
      const services = [...called.offered].filter(
        ([name]) =>
          caller.used.has(name) &&
          !caller.serves.has(name) &&
          // Both may keep the same proto. The one that answers has the say.
          (called.serves.has(name) || !caller.offered.has(name)),
      );
      if (services[0])
        put(
          caller,
          called,
          "proto",
          services[0][1],
          services.map(([name]) => name),
        );
      const shared = [...called.tables.made].filter(
        ([name]) =>
          caller.tables.used.has(name) && !caller.tables.made.has(name),
      );
      if (shared[0])
        put(
          caller,
          called,
          "shared_table",
          shared[0][1],
          shared.map(([name]) => name),
        );
    }
  }
  return calls;
}
