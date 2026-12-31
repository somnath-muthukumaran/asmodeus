import type { AppDetails } from "@asmodeus/contracts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useRun } from "../../home/useRun.ts";

export const page = "/settings/apps";

export const useAppDetails = () =>
  useLoaded<AppDetails[]>("/apps/details", [
    "app",
    "repository",
    "agreement",
    "ticket",
    "idea",
  ]);

export type SendApp = (
  method: "POST" | "PUT" | "DELETE",
  path: string,
  body?: object,
) => Promise<AppDetails>;

/** Sends the changes of one app, and shows what it has then. */
export function useSendApp(id: string, reload: () => void) {
  const { api } = useSession();
  const send: SendApp = async (method, path, body) => {
    const now = await api.request<AppDetails>(`/apps/${id}${path}`, {
      method,
      ...(body && { body }),
    });
    reload();
    return now;
  };
  return { send, ...useRun() };
}
