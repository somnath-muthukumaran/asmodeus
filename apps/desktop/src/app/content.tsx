// The pages that are built, by their path in the table of pages. The page of one
// item has its own entry, such as "/tickets/*".
import type { ComponentType } from "react";
import { Home } from "../pages/home/Home.tsx";
import { Inbox } from "../pages/inbox/Inbox.tsx";
import { Tickets } from "../pages/tickets/Tickets.tsx";
import { TicketPage } from "../pages/tickets/ticket/TicketPage.tsx";

export const content: Record<string, ComponentType> = {
  "/": Home,
  "/inbox": Inbox,
  "/tickets": Tickets,
  "/tickets/*": TicketPage,
};
