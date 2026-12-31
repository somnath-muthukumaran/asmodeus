// The top of the sidebar: which app is open, and the button that starts
// something new.
import { type AppShort, may, type StrategyRow } from "@asmodeus/contracts";
import {
  Logo,
  lettersOf,
  SidebarButton,
  SidebarSwitch,
  type SidebarSwitchProps,
} from "@asmodeus/ui";
import { useEffect } from "react";
import { useApps } from "../parts/apps.ts";
import { useParts } from "../parts/context.ts";
import { useStrategies } from "../parts/strategies.ts";
import { pageAt, sees } from "./pages.ts";
import type { Server } from "./server.ts";

/** What a strategy means, in a few words. */
const meaning: Partial<Record<string, string>> = {
  production: "every step is checked",
  mvp: "fewer steps, faster",
  prototype: "to try an idea",
  spike: "a quick test, thrown away",
};

const strategyOf = (row: StrategyRow | undefined) => {
  const name = row?.strategy.name;
  // Said only of one that is as it comes.
  const words = row && !row.edited && meaning[row.key];
  return name && words ? `${name} · ${words}` : name;
};

const seen = (me: Parameters<typeof sees>[0], path: string) => {
  const found = pageAt(path);
  return !!found && sees(me, found.page);
};

export function Switcher({
  counts,
  collapsed,
}: {
  counts: Server["counts"];
  collapsed: boolean;
}) {
  const { me, address, go, done } = useParts();
  const { apps, app, open } = useApps();
  const { at } = useStrategies();
  const organisation = me.organisation;
  if (!organisation || apps.length === 0) {
    return <Logo label="Asmodeus" variant={collapsed ? "small" : "full"} />;
  }

  const choose = (next: AppShort | undefined) => {
    if (next?.id === app?.id) return;
    open(next?.id);
    done(
      next
        ? `Switched to ${next.name}.`
        : "Showing all apps. Every item carries its app.",
    );
    // An item belongs to one app, so another app shows its list instead.
    const path = address.split("?", 1)[0] ?? "/";
    const page = pageAt(path)?.page;
    if (next && page && page.path !== path) {
      const list = page.under ?? page.path;
      go(seen(me, list) ? list : "/", true);
    }
  };

  const links = [
    {
      ...(may(me, "apps", "on")
        ? {
            label: "New app",
            note: me.alone
              ? "Name, code, strategy"
              : "Name, code, strategy, people",
          }
        : { label: "Ask for a new app" }),
      icon: "plus" as const,
      onSelect: () => go("/new-app"),
    },
    seen(me, "/settings/apps") && {
      label: "Manage apps",
      icon: "gear" as const,
      onSelect: () => go("/settings/apps"),
    },
  ].filter((item) => !!item);

  const groups: SidebarSwitchProps["groups"] = [
    {
      heading: me.alone ? "Your apps" : `Your apps in ${organisation.name}`,
      items: apps.map((one) => {
        const note = strategyOf(at(one.strategy));
        const waits = counts?.decisionsByApp[one.id] ?? 0;
        return {
          label: one.name,
          mark: lettersOf(one.name),
          ...(note && { note }),
          current: one.id === app?.id,
          count: { value: waits, label: `${waits} waiting for you` },
          onSelect: () => choose(one),
        };
      }),
    },
    {
      items: [
        {
          label: "All apps",
          note: "Inbox, Tickets and Running together",
          mark: "All",
          current: !app,
          onSelect: () => choose(undefined),
        },
      ],
    },
    ...(links.length > 0 ? [{ items: links }] : []),
    {
      heading: "Your organisations",
      items: [
        {
          label: organisation.name,
          mark: lettersOf(organisation.name),
          current: true,
          onSelect: () => {},
        },
        {
          label: "Join or create another",
          note: "Invites for you, or a new organisation",
          icon: "plus",
          onSelect: () => go("/setup"),
        },
      ],
    },
  ];

  const strategy = app && at(app.strategy)?.strategy.name;
  return (
    <SidebarSwitch
      action="Switch app"
      name={app?.name ?? "All apps"}
      note={[organisation.name, strategy].filter(Boolean).join(" · ")}
      mark={app ? lettersOf(app.name) : "All"}
      collapsed={collapsed}
      groups={groups}
    />
  );
}

/** Opens Home with an empty box, from the button and from the keyboard. */
export function New({ collapsed }: { collapsed: boolean }) {
  const { go } = useParts();
  const mac = /Mac/.test(navigator.platform);
  const start = () => go("/?new");

  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      const main = mac ? event.metaKey : event.ctrlKey;
      const other = mac ? event.ctrlKey : event.metaKey;
      if (event.key.toLowerCase() !== "n" || !main || other) return;
      if (event.altKey || event.shiftKey || event.defaultPrevented) return;
      const above = '[role="dialog"], [role="alertdialog"], [role="menu"]';
      if (document.querySelector(above)) return;
      event.preventDefault();
      if (!event.repeat) go("/?new");
    };
    addEventListener("keydown", pressed);
    return () => removeEventListener("keydown", pressed);
  }, [mac, go]);

  return (
    <SidebarButton
      icon="plus"
      label="New"
      keys={mac ? "⌘N" : "Ctrl N"}
      keyshortcuts={mac ? "Meta+N" : "Control+N"}
      collapsed={collapsed}
      onClick={start}
    />
  );
}
