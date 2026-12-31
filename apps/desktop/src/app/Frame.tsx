// The frame around every page: the sidebar or the full window, Back, the line
// about the connection, and the check of what the person may see.
import type { Me } from "@asmodeus/contracts";
import {
  applyAppearance,
  Button,
  EmptyState,
  Icon,
  IconButton,
  Loading,
  MenuEntry,
  MenuGroup,
  PageHead,
  PageState,
  Sidebar,
  SidebarPerson,
} from "@asmodeus/ui";
import { Fragment, useEffect, useRef, useState } from "react";
import { connectionOf, useOnline } from "../lib/connection.ts";
import { SessionContext, useOwnSession } from "../lib/session.ts";
import { useVisit } from "../lib/visit.ts";
import { useInboxMessages } from "../pages/inbox/messages.ts";
import { Entrance, NoTeamServer } from "../pages/setup/Entrance.tsx";
import { setupIsOpen } from "../pages/setup/steps.ts";
import { useAsking } from "../parts/asking.tsx";
import { PartsContext, useParts } from "../parts/context.ts";
import { showMoneyIn } from "../parts/decision/money.ts";
import { watchLinks } from "../shell/index.ts";
import { content } from "./content.tsx";
import styles from "./Frame.module.css";
import { Jump, JumpButton } from "./jump/Jump.tsx";
import { useRecent } from "./jump/recent.ts";
import {
  type Found,
  type PageInfo,
  pageAt,
  pages,
  sees,
  teamSettings,
} from "./pages.ts";
import { usePrefs, useSystemDark } from "./prefs.ts";
import { useLinks, useRouter } from "./router.ts";
import { New, Switcher } from "./Switcher.tsx";
import { type Server, useServer } from "./server.ts";
import { AgentsHere, Usage } from "./Usage.tsx";
import { notSeen, roleNames } from "./words.ts";

const general = pageAt("/settings/general")?.page as PageInfo;

/** Tells the person on the desktop what starts to wait, on every page. */
function Messages() {
  useInboxMessages();
  useVisit(useParts().me.person.id);
  return null;
}

const groups = ["Organisation", "This app", "You"] as const;
const inSettings = (address: string) => !!pageAt(address)?.page.settings;

export function Frame({
  url,
  secret,
  team,
}: {
  url: string;
  secret: string;
  team?: string | undefined;
}) {
  const { me, counts, offline, error, gate, enter, retry, api, listen } =
    useServer(url, secret);
  const online = useOnline();
  const connection = connectionOf({
    online,
    server: !offline,
    // Until the server has said who is here, there is only this computer.
    alone: me?.alone ?? !team,
  });
  const main = useRef<HTMLElement>(null);
  const router = useRouter(() => main.current);
  const path = router.address.split("?", 1)[0] ?? "/";
  const found = pageAt(path);
  const seen = !!me && !!found && sees(me, found.page);
  const asking = useAsking(path, !!connection.wait);
  const session = useOwnSession({ api, listen, connection }, me, asking.done);
  showMoneyIn(me?.organisation?.money);
  const [prefs, save] = usePrefs(me?.person.id);
  const [jumping, setJumping] = useState(false);
  useRecent(seen ? me.person.id : undefined, router.address);
  const systemDark = useSystemDark();

  const deny = (page: PageInfo) => {
    if (me) asking.done(notSeen(me.access, page.title));
  };
  // Links to a page that the role may not see leave the person where they are.
  const open = (to: string) => {
    const next = pageAt(to);
    if (me && next && !sees(me, next.page)) {
      deny(next.page);
    } else if (next || to === "/settings") {
      router.go(to, inSettings(path) && inSettings(to));
    }
  };
  useLinks(open);

  const opened = useRef(open);
  opened.current = open;
  // Waits for the person, so that the link can be checked.
  const ready = !!me;
  useEffect(() => {
    return ready
      ? watchLinks((page) => {
          // Whoever is in already signs in only while the data moves.
          opened.current(page.replace(/^\/sign-in\?/, "/settings/general?"));
        })
      : undefined;
  }, [ready]);

  // The address itself, and a change of access while a page is open.
  useEffect(() => {
    if (!me) return;
    if (path === "/settings") {
      router.go(teamSettings(me)?.path ?? "/settings/your-providers", true);
    } else if (!found) {
      router.go("/", true);
    } else if (!seen) {
      deny(found.page);
      router.go("/", true);
    }
  }, [me, path]);

  // Setup comes before everything else, and goes on where it was left.
  const begun = useRef(false);
  useEffect(() => {
    if (!me || begun.current) return;
    begun.current = true;
    if (path === "/" && setupIsOpen(me, prefs)) router.go("/setup", true);
  }, [me]);

  // The network is back: no need to wait for the next try.
  useEffect(() => {
    if (online) retry();
  }, [online, retry]);

  useEffect(() => {
    applyAppearance({
      theme: prefs.theme,
      textSize: "default",
      density: "comfortable",
      reducedMotion: false,
    });
  }, [prefs.theme]);

  // The title of a new page takes the focus, but not that of the first one.
  const shown = useRef<string>(undefined);
  useEffect(() => {
    if (!seen) return;
    if (shown.current !== undefined && shown.current !== path) {
      document.querySelector<HTMLElement>("#content h1")?.focus();
    }
    shown.current = path;
  }, [seen, path]);

  const full = !!found?.page.full;
  // Back names the page before. A full window can always be left.
  const before = router.before;
  const last = before && before !== router.address ? pageAt(before) : undefined;
  const back =
    me && last && sees(me, last.page)
      ? { label: last.title, onClick: router.back }
      : full
        ? { label: "Home", onClick: () => router.go("/", true) }
        : undefined;

  // Esc leaves a full window, when nothing above it took the key.
  const leave = useRef(back);
  leave.current = back;
  useEffect(() => {
    if (!full) return;
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const on = event.target as Element;
      if (on.closest?.("input, textarea, select")) return;
      leave.current?.onClick();
    };
    addEventListener("keydown", pressed);
    return () => removeEventListener("keydown", pressed);
  }, [full]);

  const dark =
    prefs.theme === "dark" || (prefs.theme === "system" && systemDark);
  const themeLabel = dark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <div className={styles.app}>
      <a className={styles.skip} href="#content">
        Skip to content
      </a>
      {connection.title && (
        <PageState
          kind="offline"
          title={connection.title}
          text={`${connection.text} ${nextTry(offline)}`.trim()}
          action={
            offline?.seconds !== undefined && (
              <Button onClick={retry}>Try again</Button>
            )
          }
        />
      )}
      {!me || !seen || !session ? (
        <main ref={main} id="content" tabIndex={-1} className={styles.main}>
          {gate ? (
            <Entrance
              api={api}
              gate={gate}
              team={team}
              enter={enter}
              ask={asking.ask}
            />
          ) : !me && team && (offline || error) ? (
            <NoTeamServer team={team} ask={asking.ask} />
          ) : (
            <Waiting me={me} error={error} />
          )}
        </main>
      ) : (
        <SessionContext value={session}>
          <PartsContext
            value={{
              me,
              address: router.address,
              go: router.go,
              back:
                !back || found.page.settings
                  ? undefined
                  : { ...back, title: `Back to ${back.label}` },
              ask: asking.ask,
              done: asking.done,
            }}
          >
            <Messages />
            {me.organisation?.movedTo && path !== "/settings/general" && (
              <PageState
                kind="offline"
                title="What is on this computer can only be read"
                text={`The organisation is at ${me.organisation.movedTo.replace(/^https?:\/\//, "")}.`}
                action={
                  sees(me, general) && (
                    <Button onClick={() => router.go(general.path)}>
                      Open General
                    </Button>
                  )
                }
              />
            )}
            {/* During Setup there is nothing to find yet. */}
            {path !== "/setup" && (
              <Jump open={jumping} onOpenChange={setJumping} />
            )}
            <div className={styles.row}>
              {!full && (
                <Sidebar
                  label="Main menu"
                  collapsed={prefs.collapsed}
                  head={
                    <Switcher counts={counts} collapsed={prefs.collapsed} />
                  }
                  toggle={{
                    label: prefs.collapsed
                      ? "Expand the sidebar"
                      : "Collapse the sidebar",
                    onClick: () => save({ collapsed: !prefs.collapsed }),
                  }}
                  person={
                    <>
                      <Usage collapsed={prefs.collapsed} />
                      <SidebarPerson
                        name={me.person.name}
                        note={
                          me.alone
                            ? undefined
                            : me.person.roles
                                .map((r) => roleNames[r])
                                .join(", ")
                        }
                        collapsed={prefs.collapsed}
                        items={[
                          {
                            label: "Your settings",
                            note: "Providers, notifications",
                            icon: "gear",
                            onSelect: () =>
                              router.go("/settings/your-providers"),
                          },
                        ]}
                      />
                    </>
                  }
                  tools={
                    <>
                      {!prefs.collapsed && (
                        <AgentsHere count={counts?.agents ?? 0} />
                      )}
                      <IconButton
                        icon="help"
                        label="Help"
                        title="Help"
                        aria-current={path === "/help" ? "page" : undefined}
                        onClick={() => router.go("/help")}
                      />
                      {teamSettings(me) && (
                        <IconButton
                          icon="gear"
                          label="Settings"
                          title="Settings"
                          onClick={() => router.go("/settings")}
                        />
                      )}
                      <IconButton
                        icon={dark ? "sun" : "moon"}
                        label={themeLabel}
                        title={themeLabel}
                        onClick={() => save({ theme: dark ? "light" : "dark" })}
                      />
                    </>
                  }
                >
                  <New collapsed={prefs.collapsed} />
                  <JumpButton
                    collapsed={prefs.collapsed}
                    onClick={() => setJumping(true)}
                  />
                  <Menu
                    me={me}
                    counts={counts}
                    at={found.page.under ?? found.page.path}
                    collapsed={prefs.collapsed}
                  />
                </Sidebar>
              )}
              {found.page.settings && (
                <Sidebar
                  label="Settings"
                  head={
                    <>
                      {back && (
                        <Button
                          variant="quiet"
                          aria-label={`Back to ${back.label}`}
                          onClick={back.onClick}
                        >
                          <Icon name="chevron" className={styles.left ?? ""} />
                          {back.label}
                        </Button>
                      )}
                      <strong className={styles.heading}>Settings</strong>
                    </>
                  }
                >
                  {groups.map((group) => {
                    const parts = pages.filter(
                      (p) => p.settings === group && sees(me, p),
                    );
                    return (
                      parts.length > 0 && (
                        <MenuGroup key={group} heading={group}>
                          {parts.map((part) => (
                            <MenuEntry
                              key={part.path}
                              label={part.title}
                              href={part.path}
                              current={part.path === path}
                            />
                          ))}
                        </MenuGroup>
                      )
                    );
                  })}
                </Sidebar>
              )}
              <main
                ref={main}
                id="content"
                tabIndex={-1}
                className={styles.main}
              >
                <Content found={found} />
              </main>
            </div>
          </PartsContext>
        </SessionContext>
      )}
      {asking.element}
    </div>
  );
}

const nextTry = (offline: Server["offline"]) => {
  if (!offline) return "";
  const { seconds } = offline;
  if (seconds === undefined) return "Trying…";
  return `Next try in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
};

function Waiting({
  me,
  error,
}: {
  me: Me | undefined;
  error?: string | undefined;
}) {
  if (!me && error) return <EmptyState role="alert" title={error} />;
  return <Loading text="Loading…" />;
}

function Menu({
  me,
  counts,
  at,
  collapsed,
}: {
  me: Me;
  counts: Server["counts"];
  at: string;
  collapsed: boolean;
}) {
  return (
    <MenuGroup>
      {pages
        .filter((page) => page.icon && sees(me, page))
        .map((page) => {
          const parts = pages.filter(
            (one) => one.part === page.path && sees(me, one),
          );
          const inside =
            page.path === at || parts.some((one) => one.path === at);
          const value = page.count ? (counts?.[page.count] ?? 0) : 0;
          return (
            <Fragment key={page.path}>
              <MenuEntry
                icon={page.icon as NonNullable<PageInfo["icon"]>}
                label={page.title}
                {...(page.note && { note: page.note })}
                href={page.path}
                current={page.path === at}
                collapsed={collapsed}
                {...(value > 0 &&
                  page.count === "decisions" && {
                    count: { value, label: `${value} waiting for you` },
                  })}
                {...(value > 0 &&
                  page.count === "agents" && {
                    state: { value, label: `${value} running`, busy: true },
                  })}
              />
              {inside &&
                !collapsed &&
                parts.map((one) => (
                  <MenuEntry
                    key={one.path}
                    inner
                    label={one.title}
                    href={one.path}
                    current={one.path === at}
                  />
                ))}
            </Fragment>
          );
        })}
    </MenuGroup>
  );
}

/** A page that is not built yet has its head and says so. */
function Content({ found: { page, title, item } }: { found: Found }) {
  const { back } = useParts();
  const Page = content[item ? `${page.path}/*` : page.path];
  if (Page) return <Page />;
  return (
    <>
      <PageHead title={title} {...(back && { back })} />
      <div className={styles.body}>
        <EmptyState title="This page is not built yet." />
      </div>
    </>
  );
}
