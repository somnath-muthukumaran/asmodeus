// When something happened, in few words. The exact time is on the pointer.
import { useSyncExternalStore } from "react";

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

const exact = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function when(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const day = (of: Date) => of.toDateString();
  if (day(at) === day(now)) return `${Math.floor(minutes / 60)} h ago`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(at) === day(yesterday)) return "yesterday";
  const date = `${at.getDate()} ${months[at.getMonth()]}`;
  return at.getFullYear() === now.getFullYear()
    ? date
    : `${date} ${at.getFullYear()}`;
}

const everyHalfMinute = (changed: () => void) => {
  const timer = setInterval(changed, 30_000);
  return () => clearInterval(timer);
};

export function Time({ at }: { at: string }) {
  useSyncExternalStore(everyHalfMinute, () => Math.floor(Date.now() / 30_000));
  const date = new Date(at);
  return (
    <time dateTime={at} title={exact.format(date)}>
      {when(date, new Date())}
    </time>
  );
}
