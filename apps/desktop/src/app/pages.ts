// The one table of pages. The menu, links, the access check and Back all read
// it, so that a new page is one line here.
import { type Feature, type Me, may } from "@asmodeus/contracts";
import type { IconName } from "@asmodeus/ui";

export type PageInfo = {
  path: string;
  title: string;
  /** Set for the pages of the menu. */
  icon?: IconName;
  note?: string;
  /** Seeing one of these is enough. Without it, the page is for everybody. */
  needs?: Feature[];
  /** Uses the whole window, without the sidebar. */
  full?: boolean;
  count?: "decisions" | "agents";
  /** Has items at `<path>/<id>`. */
  items?: boolean;
  /** Has only items; the entry of the menu that is marked for them. */
  under?: string;
  /** Stands below this entry of the menu, while the person is there. */
  part?: string;
  /** The group in the menu of Settings. */
  settings?: "Organisation" | "This app" | "You";
};

const setting = (
  settings: NonNullable<PageInfo["settings"]>,
  part: string,
  title: string,
  needs: Feature | "nothing" = "settings",
): PageInfo => ({
  path: `/settings/${part}`,
  title,
  full: true,
  settings,
  ...(settings !== "You" && needs !== "nothing" && { needs: [needs] }),
});

export const pages: PageInfo[] = [
  { path: "/", title: "Home", icon: "home" },
  { path: "/inbox", title: "Inbox", icon: "inbox", count: "decisions" },
  {
    path: "/ideas",
    title: "Ideas",
    icon: "shaping",
    needs: ["ideas"],
    items: true,
  },
  {
    path: "/tickets",
    title: "Tickets",
    icon: "tickets",
    needs: ["tickets"],
    items: true,
  },
  {
    path: "/releases",
    title: "Releases",
    needs: ["releases"],
    under: "/tickets",
  },
  {
    path: "/knowledge",
    title: "Knowledge",
    icon: "knowledge",
    needs: ["knowledge"],
  },
  { path: "/designs", title: "Designs", icon: "designs", needs: ["designs"] },
  {
    path: "/running",
    title: "Running",
    icon: "running",
    needs: ["running"],
    count: "agents",
    items: true,
  },
  {
    path: "/arsenal",
    title: "Arsenal",
    icon: "arsenal",
    note: "Your AI team",
    needs: ["models", "skills", "instr", "tools"],
  },
  {
    path: "/skills",
    title: "Skill library",
    part: "/arsenal",
    needs: ["skills"],
  },
  { path: "/help", title: "Help" },
  { path: "/setup", title: "Setup", full: true },
  // Whoever may not create an app asks for one there.
  { path: "/new-app", title: "New app", full: true },
  { path: "/new-product", title: "Something new", full: true, needs: ["apps"] },
  { path: "/first-map", title: "First map", full: true, needs: ["apps"] },
  {
    path: "/designs/workspace",
    title: "Design workspace",
    full: true,
    needs: ["designs"],
  },
  setting("Organisation", "strategies", "Strategies"),
  setting("Organisation", "providers", "Providers"),
  setting("Organisation", "apps", "Apps"),
  setting("Organisation", "people", "People and roles", "people"),
  setting("Organisation", "general", "General"),
  // Without the right it says so, and whom to ask.
  setting("Organisation", "costs", "Costs", "nothing"),
  setting("Organisation", "activity", "Activity", "nothing"),
  setting("This app", "app", "About this app"),
  setting("This app", "limits", "Decisions and limits"),
  setting("This app", "tools", "Tools and isolation"),
  setting("You", "your-providers", "Your providers"),
  setting("You", "appearance", "Appearance"),
  setting("You", "notifications", "Notifications"),
  setting("You", "computers", "Computers"),
];

export type Found = {
  page: PageInfo;
  /** The title, or the number of the item. */
  title: string;
  /** The number in the address, on the page of one item. */
  item?: string;
};

/** The page of an address, with or without its query. */
export function pageAt(address: string): Found | undefined {
  const path = address.split("?", 1)[0] ?? "";
  const exact = pages.find((page) => page.path === path && !page.under);
  if (exact) return { page: exact, title: exact.title };
  const [, base = "", item = ""] = /^(\/[^/]+)\/([^/]+)$/.exec(path) ?? [];
  const page = pages.find((p) => p.path === base && (p.items || p.under));
  return page && { page, title: item, item };
}

/**
 * Where the button Settings leads, or nothing for those who have none. Costs
 * and Activity are for everybody, so they give no button.
 */
export const teamSettings = (me: Me) =>
  pages.find(
    (p) => p.settings && p.settings !== "You" && p.needs && sees(me, p),
  );

export const sees = (me: Me, page: PageInfo) =>
  !page.needs || page.needs.some((feature) => may(me, feature, "view"));
