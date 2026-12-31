// The first map of an app: what the agent is asked for, one thing after the
// other, and what its answers have to look like.
import { readdir } from "node:fs/promises";
import type {
  AgentQuestion,
  CodeMap,
  MapPart,
  MenuScreen,
} from "@asmodeus/contracts";

const part = `{"name": "a short name", "about": "one plain sentence", "place": "its folder"}`;
const screen = `{"id": "M1", "name": "Orders", "under": "the id of another screen, or left out"}`;
const area = `{"name": "a short name", "about": "one plain sentence"}`;

/** What is asked, in this order. */
export const first = {
  parts: `# What to answer now\nThe parts, and nothing else:\n{"parts": [${part}]}`,
  screens: `Now the screens, and nothing else:\n{"screens": [${screen}]}`,
  areas: `Now the areas, and exactly three questions, or fewer when nothing is open:\n{"areas": [${area}], "questions": [{"text": "one plain question", "answers": ["two or three short answers"]}]}`,
};

/** Asks for a whole map, changed as the message wants it. */
export const changeOf = (
  { parts, areas, screens }: CodeMap,
  mark: (name: string, text: string) => string,
) =>
  `# The map\n${mark("map", JSON.stringify({ parts, areas, screens }))}

# What to answer now
Change the map as the message asks, and leave everything else as it is, letter for letter. A screen keeps its id. Look into the code when the message needs it. Answer with the whole map:
{"parts": [${part}], "areas": [${area}], "screens": [${screen}]}`;

type Wrong = { wrong: string };

function json(answer: string): Record<string, unknown> | Wrong {
  try {
    const found = JSON.parse(
      answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1),
    );
    if (found && typeof found === "object") return found;
  } catch {}
  return { wrong: "It is not JSON." };
}

const isText = (one: unknown, most: number): one is string =>
  typeof one === "string" && !!one.trim() && one.trim().length <= most;

function list(
  found: Record<string, unknown>,
  name: string,
  most: number,
): { all: Record<string, unknown>[] } | Wrong {
  const all = found[name];
  if (!Array.isArray(all)) return { wrong: `“${name}” has to be a list.` };
  if (all.length > most)
    return { wrong: `“${name}” has more than ${most} entries.` };
  if (all.some((one) => !one || typeof one !== "object"))
    return { wrong: `An entry of “${name}” has the wrong shape.` };
  return { all: all as Record<string, unknown>[] };
}

function named(
  found: Record<string, unknown>,
  name: string,
  most: number,
): { all: MapPart[] } | Wrong {
  const from = list(found, name, most);
  if ("wrong" in from) return from;
  const all: MapPart[] = [];
  for (const { name: called, about, place } of from.all) {
    if (!isText(called, 80))
      return { wrong: `Each of “${name}” needs a “name” of at most 80 signs.` };
    if (!isText(about, 300))
      return {
        wrong: `Each of “${name}” needs an “about” of at most 300 signs.`,
      };
    all.push({
      name: called.trim(),
      about: about.trim(),
      ...(isText(place, 300) && { place: place.trim() }),
    });
  }
  return { all };
}

export function partsOf(answer: string): { parts: MapPart[] } | Wrong {
  const found = json(answer);
  if (typeof found.wrong === "string") return { wrong: found.wrong };
  const parts = named(found, "parts", 100);
  return "wrong" in parts ? parts : { parts: parts.all };
}

export function screensOf(answer: string): { screens: MenuScreen[] } | Wrong {
  const found = json(answer);
  if (typeof found.wrong === "string") return { wrong: found.wrong };
  const from = list(found, "screens", 300);
  if ("wrong" in from) return from;
  const screens: MenuScreen[] = [];
  const above = new Map<string, string | undefined>();
  for (const { id, name, under } of from.all) {
    if (typeof id !== "string" || !/^M[1-9]\d*$/.test(id))
      return { wrong: "“id” of a screen is M1, M2 and so on." };
    if (above.has(id)) return { wrong: `Two screens have the id ${id}.` };
    if (!isText(name, 200))
      return { wrong: "Each screen needs a “name” of at most 200 signs." };
    const below = typeof under === "string" && under ? under : undefined;
    above.set(id, below);
    screens.push({ id, name: name.trim(), ...(below && { under: below }) });
  }
  for (const id of above.keys()) {
    let at = above.get(id);
    for (let steps = 0; at !== undefined; steps++) {
      if (!above.has(at))
        return { wrong: `A screen stands under ${at}, which does not exist.` };
      if (steps > above.size)
        return { wrong: `The screen ${id} stands under itself.` };
      at = above.get(at);
    }
  }
  return { screens };
}

export function areasOf(
  answer: string,
): { areas: MapPart[]; questions: AgentQuestion[] } | Wrong {
  const found = json(answer);
  if (typeof found.wrong === "string") return { wrong: found.wrong };
  const areas = named(found, "areas", 30);
  if ("wrong" in areas) return areas;
  if (!areas.all.length) return { wrong: "Name at least one area." };
  const asked = list(found, "questions", 3);
  if ("wrong" in asked) return asked;
  const questions: AgentQuestion[] = [];
  for (const { text, answers } of asked.all) {
    if (!isText(text, 500))
      return { wrong: "Each question needs a “text” of at most 500 signs." };
    if (
      !Array.isArray(answers) ||
      answers.length > 4 ||
      answers.some((one) => !isText(one, 200))
    )
      return { wrong: "“answers” has to be two or three short texts." };
    questions.push({ text: text.trim(), answers });
  }
  return { areas: areas.all, questions };
}

export function mapOf(answer: string): { map: Omit<CodeMap, "found"> } | Wrong {
  const parts = partsOf(answer);
  if ("wrong" in parts) return parts;
  const screens = screensOf(answer);
  if ("wrong" in screens) return screens;
  const found = json(answer);
  const areas = named(found, "areas", 30);
  if ("wrong" in areas) return areas;
  if (!areas.all.length) return { wrong: "Name at least one area." };
  return { map: { ...parts, areas: areas.all, ...screens } };
}

/** The files of the repositories that were laid out to read. */
export async function countFiles(folders: string[]): Promise<number> {
  let files = 0;
  for (const folder of folders) {
    const all = await readdir(folder, { recursive: true, withFileTypes: true });
    files += all.filter((one) => one.isFile()).length;
  }
  return files;
}
