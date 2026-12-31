// The pages that are built, by their path in the table of pages. The page of one
// item has its own entry, such as "/tickets/*".
import type { ComponentType } from "react";
import { AiTeam } from "../pages/arsenal/agents/AiTeam.tsx";
import { Skills } from "../pages/arsenal/skills/Skills.tsx";
import { Designs } from "../pages/designs/Designs.tsx";
import { Workspace } from "../pages/designs/workspace/Workspace.tsx";
import { Home } from "../pages/home/Home.tsx";
import { Ideas } from "../pages/ideas/Ideas.tsx";
import { IdeaPage } from "../pages/ideas/idea/IdeaPage.tsx";
import { Inbox } from "../pages/inbox/Inbox.tsx";
import { Knowledge } from "../pages/knowledge/Knowledge.tsx";
import { NewApp } from "../pages/new-app/NewApp.tsx";
import { ReleasePage } from "../pages/releases/ReleasePage.tsx";
import { RunLog } from "../pages/running/log/RunLog.tsx";
import { Running } from "../pages/running/Running.tsx";
import { Activity } from "../pages/settings/activity/Activity.tsx";
import { Apps } from "../pages/settings/apps/Apps.tsx";
import { Costs } from "../pages/settings/costs/Costs.tsx";
import { General } from "../pages/settings/general/General.tsx";
import { People } from "../pages/settings/people/People.tsx";
import { Providers } from "../pages/settings/providers/Providers.tsx";
import { Strategies } from "../pages/settings/strategies/Strategies.tsx";
import { Tools } from "../pages/settings/tools/Tools.tsx";
import { FirstMap } from "../pages/setup/FirstMap.tsx";
import { NewProduct } from "../pages/setup/NewProduct.tsx";
import { Setup } from "../pages/setup/Setup.tsx";
import { Tickets } from "../pages/tickets/Tickets.tsx";
import { TicketPage } from "../pages/tickets/ticket/TicketPage.tsx";

export const content: Record<string, ComponentType> = {
  "/": Home,
  "/inbox": Inbox,
  "/knowledge": Knowledge,
  "/arsenal": AiTeam,
  "/designs": Designs,
  "/designs/workspace": Workspace,
  "/ideas": Ideas,
  "/ideas/*": IdeaPage,
  "/settings/strategies": Strategies,
  "/settings/providers": Providers,
  "/settings/people": People,
  "/settings/general": General,
  "/settings/apps": Apps,
  "/settings/activity": Activity,
  "/settings/costs": Costs,
  "/settings/tools": Tools,
  "/setup": Setup,
  "/new-app": NewApp,
  "/first-map": FirstMap,
  "/new-product": NewProduct,
  "/releases/*": ReleasePage,
  "/running": Running,
  "/running/*": RunLog,
  "/skills": Skills,
  "/tickets": Tickets,
  "/tickets/*": TicketPage,
};
