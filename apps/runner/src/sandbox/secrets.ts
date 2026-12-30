// Covers keys and passwords before a text is saved or sent.
export const covered = "[covered]";

const whole = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b[rs]k_(live|test)_[A-Za-z0-9]{10,}/g,
  /\bwhsec_[A-Za-z0-9]{16,}/g,
  /\b(gh[opusr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{20,})/g,
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\bxox[a-z]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
];
// The value is covered, the name and the quotes stay.
const name =
  /["']?\b[\w.-]{0,60}(?:password|passwd|passphrase|secret|token|api[_-]?key|private[_-]?key|access[_-]?key)["']?\s*[:=]\s*/
    .source;
const named = [
  /(\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?(?:bearer|basic|token)\s+)(?!\[covered)[^\s"',;]{6,}/gi,
  /(:\/\/[^\s/:@]{1,100}:)(?!\[covered)[^\s/@]{3,}(?=@)/g,
  new RegExp(`(${name}")[^"\\n]{6,}(?=")`, "gi"),
  new RegExp(`(${name}')[^'\\n]{6,}(?=')`, "gi"),
  new RegExp(`(${name})(?!\\[covered)[^\\s"',;)}\\]]{8,}`, "gi"),
];

export function cover(text: string): string {
  let result = text;
  for (const one of whole) result = result.replace(one, covered);
  for (const one of named) result = result.replace(one, `$1${covered}`);
  return result;
}

/**
 * The same, and a text keeps its number of lines: a key over several lines is
 * covered line by line.
 */
export const coverLines = (text: string): string =>
  cover(
    text.replace(whole[0] as RegExp, (key) =>
      key
        .split("\n")
        .map(() => covered)
        .join("\n"),
    ),
  );

export const holdsSecret = (text: string): boolean => cover(text) !== text;

/** Covers every text inside a value that is about to be saved or sent. */
export function coverAll<T>(value: T): T {
  if (typeof value === "string") return cover(value) as T;
  if (Array.isArray(value)) return value.map(coverAll) as T;
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, coverAll(one)]),
    ) as T;
  return value;
}
