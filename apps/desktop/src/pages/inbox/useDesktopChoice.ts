import type { NotificationView } from "@asmodeus/contracts";
import type { MenuItem } from "@asmodeus/ui";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";

const choices = [
  ["All", () => true],
  ["Decisions", (key: string) => key === "decision" || key === "blocked"],
  ["None", () => false],
] as const;

/** The three usual choices of what pops up. The page in Settings has each one. */
export function useDesktopChoice(): MenuItem[] {
  const { api, connection } = useSession();
  const { done } = useParts();
  const { data, reload } = useLoaded<NotificationView>("/notifications", [
    "person",
  ]);
  if (!data?.events) return [];
  const can = data.events.filter((e) => !e.never?.includes("desktop"));
  const save = async (label: string, on: (key: string) => boolean) => {
    try {
      await api.request("/notifications", {
        method: "PUT",
        body: {
          email: data.email,
          quiet: data.quiet,
          events: data.events.map(({ key, inbox, desktop, email }) => ({
            key,
            inbox,
            desktop: can.some((e) => e.key === key) ? on(key) : desktop,
            email,
          })),
        },
      });
      done(`Desktop notifications: ${label}.`);
      reload();
    } catch (reason) {
      done(reason instanceof Error ? reason.message : "Nothing was changed.");
    }
  };
  return choices.map(([label, on]) => ({
    label: `Desktop notifications: ${label}`,
    ...(can.every((e) => e.desktop === on(e.key)) && {
      icon: "approve" as const,
      note: "Chosen now",
    }),
    ...(connection.wait && { disabled: true }),
    onSelect: () => void save(label, on),
  }));
}
