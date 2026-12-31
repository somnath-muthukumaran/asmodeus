import type {
  Currency,
  General,
  LogTime,
  MoveStep,
  WorkDay,
} from "@asmodeus/contracts";
import { currencySigns } from "../../../parts/decision/money.ts";

export const week: { value: WorkDay; short: string; name: string }[] = [
  { value: "monday", short: "Mo", name: "Monday" },
  { value: "tuesday", short: "Tu", name: "Tuesday" },
  { value: "wednesday", short: "We", name: "Wednesday" },
  { value: "thursday", short: "Th", name: "Thursday" },
  { value: "friday", short: "Fr", name: "Friday" },
  { value: "saturday", short: "Sa", name: "Saturday" },
  { value: "sunday", short: "Su", name: "Sunday" },
];

export const weekText = (days: readonly WorkDay[]) =>
  week
    .filter((day) => days.includes(day.value))
    .map((day) => day.name)
    .join(", ");

export const currencies = (["USD", "INR", "EUR"] satisfies Currency[]).map(
  (value) => ({ value, label: `${value} ${currencySigns[value]}` }),
);

export const logTimes = (
  ["30 days", "90 days", "1 year"] satisfies LogTime[]
).map((value) => ({ value, label: value }));

export const signedInTimes = ["7", "30", "90"].map((value) => ({
  value,
  label: `${value} days`,
}));

// Browsers list some places under an old name.
const newNames: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
};

/** All places, and how far each is from the time of the world now. */
export function zones(chosen: string, now = new Date()) {
  const known = Intl.supportedValuesOf("timeZone").map(
    (zone) => newNames[zone] ?? zone,
  );
  const all = [...new Set(["UTC", chosen, ...known])].sort();
  return all.map((zone) => ({ value: zone, label: zoneText(zone, now) }));
}

export function zoneText(zone: string, now = new Date()) {
  const named = zone.replaceAll("_", " ");
  if (zone === "UTC") return named;
  try {
    const part = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      timeZoneName: "longOffset",
    })
      .formatToParts(now)
      .find((one) => one.type === "timeZoneName")?.value;
    return `${named} · ${part === "GMT" ? "UTC" : part?.replace("GMT", "UTC")}`;
  } catch {
    // A place that this browser does not know.
    return named;
  }
}

export function rateText({ money }: General) {
  if (!money) return undefined;
  const { currency, perDollar, day } = money;
  const date = new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return `$1 is ${currencySigns[currency]}${perDollar.toFixed(2)} by the rate of ${date}.`;
}

export const hostText = (address: string) =>
  address.replace(/^https?:\/\//, "");

/** The steps in their order, as the person reads them. */
export const steps = (
  back: boolean,
): { step: MoveStep; doing: string; done: string }[] => [
  {
    step: "stopping",
    doing: "Stopping the agents",
    done: "The agents have stopped",
  },
  {
    step: "copying",
    doing: "Copying and comparing",
    done: "Everything arrived and is the same",
  },
  ...(back
    ? []
    : [
        {
          step: "sign_in" as const,
          doing: "Sign in on the team server",
          done: "You can sign in there",
        },
        {
          step: "ready" as const,
          doing: "Ready to switch over",
          done: "Asked to switch over",
        },
      ]),
  {
    step: "finishing",
    doing: "Waiting for the answer of the team server",
    done: "Switched over",
  },
];

/** What no move takes along. */
export const staysHere = [
  "Sign-ins of the coding tools. Each computer has its own.",
  "Secret values, such as test keys. They stay in the key store of this computer.",
  "Your code. Repositories stay where they are.",
];
