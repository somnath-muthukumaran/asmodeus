// The three states of the connection, what still works in each, and the words
// for it.
import { useSyncExternalStore } from "react";

export type Connection = {
  state: "online" | "server_away" | "offline";
  /** The line at the top. */
  title?: string;
  text?: string;
  /**
   * Why approving and the settings of the team have to wait, for the button.
   * Left out when they are possible.
   */
  wait?: string;
};

export function connectionOf({
  online,
  server,
  alone,
}: {
  /** This computer has a network. */
  online: boolean;
  /** The server answers. */
  server: boolean;
  /** The server is on this computer, and there is no team. */
  alone: boolean;
}): Connection {
  if (server && online) return { state: "online" };
  if (alone && server) {
    return {
      state: "offline",
      title: "This computer is offline.",
      text: "You can read, write and decide. Agents wait at their last checkpoint.",
    };
  }
  if (alone) {
    return {
      state: "server_away",
      title: "The server does not answer.",
      text: "You can read and write notes. Deciding and settings have to wait.",
      wait: "Possible again when the server answers",
    };
  }
  if (online) {
    return {
      state: "server_away",
      title: "The team server does not answer.",
      text: "You can read and write notes, and your own agents go on. Approving and team settings have to wait.",
      wait: "Possible again when the server answers",
    };
  }
  return {
    state: "offline",
    title: "This computer is offline.",
    text: "You can read and write notes. Approving and team settings have to wait.",
    wait: "Possible again when you are online",
  };
}

/** Whether this computer has a network. */
export const useOnline = () =>
  useSyncExternalStore(
    (changed) => {
      addEventListener("online", changed);
      addEventListener("offline", changed);
      return () => {
        removeEventListener("online", changed);
        removeEventListener("offline", changed);
      };
    },
    () => navigator.onLine,
  );
