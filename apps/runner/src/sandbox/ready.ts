// Says whether a closed space can start on this computer. The app shows the
// command and why it is needed. It never runs it and never asks for a password.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Ready =
  | { ready: true }
  | { ready: false; reason: string; command?: string; why?: string };

/** Why there is no closed space, and what an administrator can do about it. */
export class NotReady extends Error {
  readonly command: string | undefined;
  readonly why: string | undefined;
  constructor(state: Extract<Ready, { ready: false }>) {
    super(state.reason);
    this.command = state.command;
    this.why = state.why;
  }
}

export const allowBubblewrap = `sudo tee /etc/apparmor.d/bwrap >/dev/null <<'EOF'
abi <abi/4.0>,
include <tunables/global>
profile bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
  include if exists <local/bwrap>
}
EOF
sudo systemctl reload apparmor`;

type Try = (command: string, args: string[]) => Promise<unknown>;
const really: Try = (command, args) => run(command, args, { timeout: 10_000 });

export async function spaceReady(
  system: NodeJS.Platform = process.platform,
  attempt: Try = really,
): Promise<Ready> {
  if (system === "darwin") {
    try {
      await attempt("/usr/bin/sandbox-exec", [
        "-p",
        "(version 1)(allow default)",
        "/usr/bin/true",
      ]);
      return { ready: true };
    } catch {
      return {
        ready: false,
        reason: "This Mac does not start its closed space.",
      };
    }
  }
  if (system !== "linux")
    return {
      ready: false,
      reason: "There is no closed space for this system yet.",
    };
  try {
    await attempt("/usr/bin/bwrap", ["--version"]);
  } catch {
    return {
      ready: false,
      reason: "Bubblewrap is not installed.",
      command: "sudo apt install bubblewrap",
      why: "Agents work in a closed space. On Linux this program makes it.",
    };
  }
  const outer = ["--unshare-all", "--ro-bind", "/", "/", "--proc", "/proc"];
  try {
    await attempt("/usr/bin/bwrap", [...outer, "/usr/bin/true"]);
    await attempt("/usr/bin/bwrap", [
      ...outer,
      "/usr/bin/bwrap",
      "--unshare-user",
      "--unshare-pid",
      "--ro-bind",
      "/",
      "/",
      "--proc",
      "/proc",
      "/usr/bin/true",
    ]);
    return { ready: true };
  } catch {
    return {
      ready: false,
      reason: "This system does not let Bubblewrap make a closed space.",
      command: allowBubblewrap,
      why: "Ubuntu blocks this at first. An administrator allows it once, for this one program only.",
    };
  }
}
