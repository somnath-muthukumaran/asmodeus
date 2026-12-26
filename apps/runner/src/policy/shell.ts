// Reads a line of shell far enough to say which programs it starts. A part that
// is only known when it runs, such as a variable, is marked and never guessed.
// This file is also copied into closed spaces, so it needs nothing but Node.

/** Stands in a word for a part that cannot be known before it runs. */
export const unknown = "\0";

export interface Command {
  /** The words, without assignments and redirections. */
  words: string[];
  /** Its input is what another command writes. */
  piped: boolean;
  /** Text that is given as its input. */
  input?: string;
  /** Its input comes from a file. */
  fromFile?: boolean;
}

export interface Line {
  commands: Command[];
  /** A quote or a bracket is not closed. */
  broken: boolean;
}

const keywords = new Set(
  "if then else elif fi while until do done ! { } time coproc".split(" "),
);
const assignment = /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/;

export function parse(line: string, depth = 0): Line {
  const commands: Command[] = [];
  let broken = depth > 8;
  if (broken) return { commands, broken };
  let words: string[] = [];
  let word: string | undefined;
  let piped = false;
  let input: string | undefined;
  let fromFile = false;
  // What the next word is, when it is not an argument.
  let next: "skip" | "file" | "text" | "end" | "endTabs" | undefined;
  const heredocs: { end: string; tabs: boolean; command?: Command }[] = [];
  const waiting: typeof heredocs = [];
  let i = 0;

  const inner = (text: string) => {
    const found = parse(text, depth + 1);
    commands.push(...found.commands);
    broken ||= found.broken;
  };
  const add = (text: string) => {
    word = (word ?? "") + text;
  };
  const endWord = () => {
    if (word === undefined) return;
    const done = word;
    word = undefined;
    if (next === "text") input = `${done}\n`;
    else if (next === "file") fromFile = true;
    else if (next === "end" || next === "endTabs")
      waiting.push({ end: done, tabs: next === "endTabs" });
    else if (next !== "skip") words.push(done);
    next = undefined;
  };
  const endCommand = (pipes = false) => {
    endWord();
    let start = 0;
    while (start < words.length) {
      const one = words[start] as string;
      if (keywords.has(one) || assignment.test(one)) start++;
      else break;
    }
    let rest = words.slice(start);
    // A list that is walked through, and a pattern, start nothing.
    if (["for", "select", "case", "esac", "function"].includes(rest[0] ?? "")) {
      const at = rest[0] === "case" ? rest.indexOf("in") : -1;
      rest = at > 0 ? rest.slice(at + 1) : [];
    }
    if (rest.length > 0) {
      const command: Command = {
        words: rest,
        piped,
        ...(input === undefined ? {} : { input }),
        ...(fromFile ? { fromFile } : {}),
      };
      commands.push(command);
      for (const one of waiting) one.command = command;
    }
    heredocs.push(...waiting.splice(0));
    words = [];
    input = undefined;
    fromFile = false;
    piped = pipes;
  };

  /** Reads up to the closing bracket of $( or <( and gives what is between. */
  const bracket = () => {
    let open = 1;
    const from = i;
    let quote = "";
    for (; i < line.length; i++) {
      const c = line[i] as string;
      if (c === "\\" && quote !== "'") i++;
      else if (quote) quote = c === quote ? "" : quote;
      else if (c === "'" || c === '"') quote = c;
      else if (c === "(") open++;
      else if (c === ")" && --open === 0) return line.slice(from, i++);
    }
    broken = true;
    return line.slice(from);
  };
  const backticks = () => {
    const end = line.indexOf("`", i);
    if (end < 0) broken = true;
    const text = line.slice(i, end < 0 ? line.length : end);
    i = end < 0 ? line.length : end + 1;
    return text;
  };
  /** After a "$". */
  const variable = () => {
    const c = line[i] ?? "";
    if (c === "(") {
      i++;
      const text = bracket();
      if (!text.startsWith("(")) inner(text);
      add(unknown);
    } else if (c === "{") {
      const end = line.indexOf("}", i);
      if (end < 0) broken = true;
      i = end < 0 ? line.length : end + 1;
      add(unknown);
    } else if (/[A-Za-z_]/.test(c)) {
      while (/\w/.test(line[i] ?? "")) i++;
      add(unknown);
    } else if (/[0-9@*#?$!-]/.test(c)) {
      i++;
      add(unknown);
    } else add("$");
  };

  while (i < line.length) {
    const c = line[i++] as string;
    if (c === "\\") {
      if (line[i] !== "\n") add(line[i] ?? "");
      i++;
    } else if (c === "'") {
      const end = line.indexOf("'", i);
      if (end < 0) broken = true;
      add(line.slice(i, end < 0 ? line.length : end));
      i = end < 0 ? line.length : end + 1;
    } else if (c === '"') {
      add("");
      let closed = false;
      while (i < line.length) {
        const d = line[i++] as string;
        if (d === '"') {
          closed = true;
          break;
        }
        if (d === "\\" && /["\\$`\n]/.test(line[i] ?? "")) {
          if (line[i] !== "\n") add(line[i] as string);
          i++;
        } else if (d === "$") variable();
        else if (d === "`") {
          inner(backticks());
          add(unknown);
        } else add(d);
      }
      broken ||= !closed;
    } else if (c === "$" && line[i] === "'") {
      i++;
      let text = "";
      while (i < line.length && line[i] !== "'") {
        if (line[i] === "\\") text += line[i++];
        text += line[i++] ?? "";
      }
      broken ||= line[i++] !== "'";
      // Signs written as numbers could spell anything.
      add(text.includes("\\") ? unknown : text);
    } else if (c === "$") variable();
    else if (c === "`") {
      inner(backticks());
      add(unknown);
    } else if (c === " " || c === "\t" || c === "\r") endWord();
    else if (c === "#" && word === undefined) {
      const end = line.indexOf("\n", i);
      i = end < 0 ? line.length : end;
    } else if (c === "\n") {
      endCommand(line[i - 2] === "|");
      for (const one of heredocs.splice(0)) {
        let text = "";
        while (i < line.length) {
          const end = line.indexOf("\n", i);
          const raw = line.slice(i, end < 0 ? line.length : end);
          i = end < 0 ? line.length : end + 1;
          if ((one.tabs ? raw.replace(/^\t+/, "") : raw) === one.end) break;
          text += `${raw}\n`;
        }
        if (one.command) one.command.input = text;
      }
    } else if (c === "<" || c === ">") {
      if (line[i] === "(") {
        i++;
        inner(bracket());
        add(unknown);
        continue;
      }
      // A number right before it belongs to the redirection.
      if (word !== undefined && /^\d+$/.test(word)) word = undefined;
      endWord();
      if (c === "<" && line[i] === "<") {
        i++;
        if (line[i] === "<") {
          i++;
          next = "text";
        } else {
          next = line[i] === "-" ? "endTabs" : "end";
          if (line[i] === "-") i++;
        }
      } else {
        const both = line[i] === "&";
        if (line[i] === ">" || line[i] === "&" || line[i] === "|") i++;
        next = c === "<" && !both ? "file" : "skip";
      }
    } else if (c === "&" && line[i] === ">") {
      endWord();
      i++;
      if (line[i] === ">") i++;
      next = "skip";
    } else if (c === ";" || c === "&" || c === "|") {
      const double = line[i] === c;
      if (double) i++;
      if (c === "|" && line[i] === "&") i++;
      endCommand(c === "|" && !double);
    } else if (c === "(" || c === ")")
      endCommand(piped && !word && !words.length);
    else add(c);
  }
  endCommand();
  return { commands, broken };
}

/** A word as the shell would read it again, without meaning anything. */
export const quoted = (word: string) =>
  /^[\w./:=@%+,-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
