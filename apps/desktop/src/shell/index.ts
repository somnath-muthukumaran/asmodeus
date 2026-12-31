// What the pages may ask the desktop app. In a plain browser there is no app,
// and each of these says so or does nothing.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** The server and the runner. The secret stays in memory, never in storage. */
export type EngineState =
  | { state: "starting" }
  /** `team` is the address of the team server, when there is one. */
  | { state: "ready"; url: string; secret: string; team?: string }
  | { state: "stopped"; message: string; details?: string }
  /** The page is not open in the app. */
  | { state: "outside" };

/** Tests put the server of a test here. A release has no such place. */
const ofTest = (): EngineState | undefined =>
  import.meta.env.DEV
    ? (globalThis as { asmodeusTest?: EngineState }).asmodeusTest
    : undefined;

/** Calls `show` with the state now and after each change. */
export function watchEngine(show: (state: EngineState) => void): () => void {
  if (!isTauri()) {
    show(ofTest() ?? { state: "outside" });
    return () => {};
  }
  let ended = false;
  let heard = false;
  // Listens first and then asks, so that no change is missed.
  const listening = listen<EngineState>("engine", ({ payload }) => {
    heard = true;
    if (!ended) show(payload);
  });
  void listening.then(async () => {
    const now = await invoke<EngineState>("engine");
    // What was heard in between is newer.
    if (!ended && !heard) show(now);
  });
  return () => {
    ended = true;
    void listening.then((unlisten) => unlisten());
  };
}

/** Starts the programs again after they stopped. */
export async function retryEngine(): Promise<void> {
  if (isTauri()) await invoke("retry");
}

/** Uses the team server at this address from now on. The app starts anew. */
export async function joinTeamServer(address: string): Promise<void> {
  if (isTauri()) await invoke("use_team", { address });
}

/** Leaves the team server. */
export async function leaveTeamServer(): Promise<void> {
  if (isTauri()) await invoke("use_this_computer");
}

/** Opens the page of an account elsewhere in the browser of the person. */
export async function openSignIn(page: string): Promise<void> {
  if (isTauri()) await invoke("open_sign_in", { page });
}

/** Calls `open` with the page of each link, also of the one that started the app. */
export function watchLinks(open: (page: string) => void): () => void {
  if (!isTauri()) {
    // Tests hand on a link in this way. A release does not listen.
    if (!import.meta.env.DEV || typeof document === "undefined") {
      return () => {};
    }
    const heard = (event: Event) => open((event as CustomEvent<string>).detail);
    addEventListener("asmodeus-link", heard);
    return () => removeEventListener("asmodeus-link", heard);
  }
  let ended = false;
  // Each link is taken from the app, so that none opens again after a reload.
  const take = async () => {
    const page = await invoke<string | null>("opened_link");
    if (!ended && page !== null) open(page);
  };
  const listening = listen("link", take);
  void listening.then(take);
  return () => {
    ended = true;
    void listening.then((unlisten) => unlisten());
  };
}

/** Whether this is the app, and not a page in a browser. */
export const inApp = () => isTauri();

/**
 * Shows a desktop message; a click on it opens `path`. Says false where there
 * is no app.
 */
export async function notify(message: {
  title: string;
  text: string;
  path: string;
}): Promise<boolean> {
  if (!isTauri()) return false;
  await invoke("notify", message);
  return true;
}

/** Only the app can open the folder dialog of the system. */
export const canChooseFolder = () => isTauri();

/** The folder the person chose, or nothing when they closed the dialog. */
export async function chooseFolder(): Promise<string | undefined> {
  if (!isTauri()) return undefined;
  return (await invoke<string | null>("choose_folder")) ?? undefined;
}

/** Saves a text as a file. False when the person closed the dialog. */
export async function saveText(name: string, text: string): Promise<boolean> {
  if (isTauri()) return invoke<boolean>("save_text", { name, text });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
  return true;
}

/** Saves a file as it is. False when the person closed the dialog. */
export async function saveFile(name: string, content: Blob): Promise<boolean> {
  if (isTauri())
    return invoke<boolean>(
      "save_file",
      new Uint8Array(await content.arrayBuffer()),
      { headers: { name } },
    );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(content);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
  return true;
}

/** Only the app can reach the key store of the system. */
export const canKeepKeys = () => isTauri();

/** A setting of an app that has a test key. The key itself never comes back. */
export interface TestKey {
  name: string;
  host?: string;
}

export const testKeys = async (appId: string): Promise<TestKey[]> =>
  isTauri() ? invoke<TestKey[]>("test_keys", { appId }) : [];

/** Fails with a sentence, such as for a live key. */
export const keepTestKey = (
  appId: string,
  name: string,
  value: string,
  host: string,
) => invoke<void>("keep_test_key", { appId, name, value, host });

export const forgetTestKey = (appId: string, name: string) =>
  invoke<void>("forget_test_key", { appId, name });

/** Hands the test keys of an app to the runner, for the next one it opens. */
export async function lendTestKeys(appId: string): Promise<void> {
  if (isTauri()) await invoke("lend_test_keys", { appId });
}

const local = /^https?:\/\/(localhost|127\.0\.0\.1):\d{1,5}(\/|$)/;

/** Opens an app that runs on this computer in the browser of the system. */
export async function openAddress(address: string): Promise<void> {
  if (isTauri()) await invoke("open_address", { address });
  else if (local.test(address)) window.open(address, "_blank", "noopener");
}
