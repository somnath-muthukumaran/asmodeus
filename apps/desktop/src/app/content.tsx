// The pages that are built, by their path in the table of pages.
import type { ComponentType } from "react";
import { Inbox } from "../pages/inbox/Inbox.tsx";

export const content: Record<string, ComponentType> = {
  "/inbox": Inbox,
};
