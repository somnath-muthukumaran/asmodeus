// Tells a plan that is used up from a tool that is only busy for a moment.
const over =
  /usage.?limit|\bquota\b|hit your [\w -]*limit|limit reached|out of (extra )?(usage|credits)|insufficient (credits|balance)/i;
/** Limits of a minute are over before another tool has begun. */
const short = /per[ _-]?(minute|second)|\b[rt]pm\b/i;

/** When the tool does not say when, it is asked again after this long. */
const usual = 30 * 60_000;
const longest = 8 * 24 * 60 * 60_000;
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const units = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };

function named(reason: string, now: number): number | undefined {
  const seconds = /\|(\d{10})\b/.exec(reason)?.[1];
  if (seconds) return Number(seconds) * 1000;
  const date = /\b\d{4}-\d\d-\d\dT\d\d:\d\d[\d:.]*(Z|[+-]\d\d:\d\d)/.exec(
    reason,
  );
  if (date) return Date.parse(date[0]);
  const spans = /\bin((?:[\s,]+(?:and\s+)?\d+\s*(?:d|h|m|s)[a-z]*)+)/i.exec(
    reason,
  )?.[1];
  if (spans) {
    let sum = now;
    for (const [, n, unit] of spans.matchAll(/(\d+)\s*([dhms])/gi))
      sum += Number(n) * units[unit?.toLowerCase() as keyof typeof units];
    return sum;
  }
  const clock =
    /\b(?:resets?|again|until)\s+(?:at\s+|on\s+)?(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:at\s+)?)?(\d{1,2})(?::(\d\d))?\s*(am|pm)\b(?:\s*\(([\w/+-]+)\))?/i.exec(
      reason,
    );
  if (!clock) return undefined;
  const [, month, day, hour, minute = "0", half, zone] = clock;
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const utc = zone === "UTC";
  // The time of another place is not turned into ours. It is asked again.
  if (zone && !utc && zone !== here) return undefined;
  const at = new Date(now);
  const h = (Number(hour) % 12) + (half?.toLowerCase() === "pm" ? 12 : 0);
  if (utc) at.setUTCHours(h, Number(minute), 0, 0);
  else at.setHours(h, Number(minute), 0, 0);
  if (month && day) {
    const index = months.indexOf(month.toLowerCase());
    if (index < 0) return undefined;
    if (utc) at.setUTCMonth(index, Number(day));
    else at.setMonth(index, Number(day));
    if (at.getTime() < now) at.setFullYear(at.getFullYear() + 1);
  } else if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/**
 * Until when the plan of a tool takes no more work, from what the tool said when
 * it gave up. Undefined when its plan is not the reason.
 */
export function planOver(reason: string, now = Date.now()): number | undefined {
  if (!over.test(reason) || short.test(reason)) return undefined;
  const until = named(reason, now);
  return until !== undefined && until > now && until <= now + longest
    ? until
    : now + usual;
}
