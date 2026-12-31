import type {
  CostOverview,
  CostPeriod,
  CostRow,
  CostRowBy,
} from "@asmodeus/contracts";
import { amount, dollars, toCents } from "../../../parts/decision/money.ts";
import { providerName } from "../../running/rows.ts";

export type View = { period: CostPeriod; by: CostRowBy; appId?: string };

const periods: CostPeriod[] = ["today", "week", "month"];
const ways: CostRowBy[] = ["app", "ticket", "person", "provider"];

/** What the address asks for. Anything else shows the month by app. */
export function viewOf(address: string, alone: boolean): View {
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const by = ways.find((way) => way === params.get("by")) ?? "app";
  const appId = params.get("app");
  return {
    period: periods.find((one) => one === params.get("period")) ?? "month",
    by: alone && by === "person" ? "app" : by,
    ...(appId && { appId }),
  };
}

export const headers: Record<CostRowBy, string> = {
  app: "App",
  ticket: "Ticket",
  person: "Person",
  provider: "Provider",
};

export const waysFor = (alone: boolean) =>
  ways
    .filter((way) => !alone || way !== "person")
    .map((way) => ({ value: way, label: headers[way] }));

const day = (at: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${at}T00:00:00Z`).toLocaleDateString("en-GB", {
    ...options,
    timeZone: "UTC",
  });

/** Limits count a careful estimate where a price is not known. */
export function monthLine({ month, limit }: CostOverview): string {
  if (limit === undefined) return "No limit is set";
  const left = limit - month.countsAs;
  return left >= 0
    ? `${toCents(left)} left of ${dollars(limit)}`
    : `${toCents(-left)} over the limit of ${dollars(limit)}`;
}

const known = (sum: CostOverview["month"]) => amount(sum) ?? "";

/** Small enough for a box. The line below says that a part is missing. */
const figure = (sum: CostOverview["month"]) =>
  sum.notKnown && !sum.usd ? "Not known" : toCents(sum.usd);

export function cards(data: CostOverview) {
  const text = (line: string, sum: CostOverview["month"]) =>
    sum.notKnown && sum.usd ? `${line}. Price not known for part` : line;
  return [
    {
      value: "today",
      label: "Today",
      figure: figure(data.today),
      text: text(
        `${day(data.day, { weekday: "long" })}, ${day(data.day, { day: "numeric", month: "short" })}`,
        data.today,
      ),
    },
    {
      value: "week",
      label: "This week",
      figure: figure(data.week),
      text: text("Since Monday", data.week),
    },
    {
      value: "month",
      label: "This month",
      figure: figure(data.month),
      text: text(monthLine(data), data.month),
    },
  ];
}

const without: Record<CostRowBy, [none: string, gone: string]> = {
  app: ["In no app", "An app that is gone"],
  ticket: ["Without a ticket", "A ticket you cannot see"],
  person: ["Nobody", "Somebody who left"],
  provider: ["No provider", "Another provider"],
};

export const nameOf = (row: CostRow, by: CostRowBy) =>
  row.name ?? without[by][row.key ? 1 : 0];

export function noteOf(row: CostRow, by: CostRowBy): string | undefined {
  if (by === "app") {
    return row.tickets === 1 ? "1 ticket" : `${row.tickets} tickets`;
  }
  if (by !== "provider") return undefined;
  if (row.sum.notKnown === row.sum.lines) return "The price is not known";
  return row.workedOut
    ? `Estimated: ${providerName(row.key)} reports the use, not the amount`
    : "Reported by the provider";
}

export const shareOf = (row: CostRow, data: CostOverview) =>
  data.sum.usd > 0 ? row.sum.usd / data.sum.usd : 0;

export const rowAmount = (row: CostRow) => known(row.sum);
export const total = (data: CostOverview) => known(data.sum);

const fileOf: Record<CostPeriod, (at: string) => string> = {
  today: () => "today",
  week: () => "this-week",
  month: (at) => day(at, { month: "long" }).toLowerCase(),
};

/** A cell never starts a formula in the program that opens the file. */
function cell(value: string | number): string {
  const text = String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text);
  return `"${safe ? "'" : ""}${text.replaceAll('"', '""')}"`;
}

/** The table as a file, with the same rows and the same sum. */
export function tableFile(data: CostOverview, view: View, whole: string) {
  const limits = hasLimits(view);
  const usd = (value: number) => Number(value.toFixed(6));
  const line = (name: string, number: string, sum: CostRow["sum"]) => [
    name,
    ...(view.by === "ticket" ? [number] : []),
    data.sum.usd > 0 ? Number(((sum.usd / data.sum.usd) * 100).toFixed(2)) : 0,
    usd(sum.usd),
    sum.notKnown,
  ];
  const lines = [
    [
      headers[view.by],
      ...(view.by === "ticket" ? ["Number"] : []),
      "Share in %",
      "Amount in USD",
      "Runs without a known price",
      ...(limits ? ["Limit a month in USD"] : []),
    ],
    ...data.rows.map((row) => [
      ...line(nameOf(row, view.by), row.number ?? "", row.sum),
      ...(limits ? [row.limit ?? ""] : []),
    ]),
    [...line(whole, "", data.sum), ...(limits ? [data.limit ?? ""] : [])],
  ];
  return {
    name: `costs-${fileOf[view.period](data.day)}.csv`,
    text: `${lines.map((one) => one.map(cell).join(",")).join("\r\n")}\r\n`,
  };
}

/** Limits are for a month and for a whole app. */
export const hasLimits = ({ period, by, appId }: View) =>
  period === "month" && by === "app" && !appId;
