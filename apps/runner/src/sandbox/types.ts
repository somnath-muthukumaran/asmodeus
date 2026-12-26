import type { Guard, GuardRules } from "../policy/space.ts";
import type { ToolKey } from "../providers/types.ts";

/** Nothing, only to install software, or any website. */
export type Internet = "none" | "registry" | "any";

export interface SpaceOptions {
  tool: ToolKey;
  /** The programs the tool itself has to start, with their real paths. */
  programs: string[];
  /** A new folder of the runner for this run. Agents cannot write here. */
  dir: string;
  /** The home that was made for this run. */
  home: string;
  /** The one folder the agent may change. */
  folder: string;
  /** Other repositories of the app, and its documents. */
  readOnly: string[];
  /** Folders of languages, such as the one Node is in. */
  toolchains: string[];
  internet: Internet;
  /** Patterns of files that are never read or written, such as ".env*". */
  protectedFiles: string[];
  /** For text from outside: the agent reads, but changes nothing and has no network. */
  readsOutside?: boolean;
  /** Nothing may be written, as when only a plan is wanted. */
  writesNothing?: boolean;
  /** More addresses that commands may reach, after a person said yes. */
  hosts?: string[];
  /** The command rules of the run. `asked` hears what a person has to say yes to. */
  guard?: { rules: Omit<GuardRules, "root">; asked: (body: string) => void };
  /** Where the tool keeps its sign-in. Left out, it is not opened. */
  signIn?: SignInPlace;
}

/** Where one tool keeps its sign-in on this computer. Never what is in it. */
export interface SignInPlace {
  /**
   * Files that are linked into the home of the run, never copied. A database
   * writes more files beside itself, so its folder is opened as a whole.
   */
  files: { real: string; inHome: string; database?: boolean }[];
  /** The tool asks the keychain of the Mac by itself. */
  keychain: boolean;
}

/** Everything about a space, with real paths and the ports that were found. */
export interface Plan extends SpaceOptions {
  tmp: string;
  /** Ports for servers that a test starts. */
  ports: number[];
  toolProxy: number;
  commandProxy: number;
  /** The guard that was written for this run. */
  guarded?: Guard;
}

/** What the space for commands is made from. A running app has nothing more. */
export type CommandPlan = Pick<
  Plan,
  | "folder"
  | "tmp"
  | "readOnly"
  | "toolchains"
  | "protectedFiles"
  | "readsOutside"
  | "writesNothing"
  | "guarded"
  | "ports"
  | "commandProxy"
> & {
  /** More folders it may write, such as one that two parts of an app share. */
  writable?: string[];
};
