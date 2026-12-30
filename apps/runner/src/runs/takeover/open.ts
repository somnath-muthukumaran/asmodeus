// Opens the folder of a person in the program they chose. No shell is involved,
// so a name of a folder is never read as a command.
import { spawn } from "node:child_process";
import type { ByHand } from "@asmodeus/contracts";

type Where = ByHand["where"];
const names: Record<Where, string> = {
  terminal: "The terminal",
  editor: "VS Code",
  folder: "The folder",
};

/** The program, what it is told, and where it starts. */
export function programFor(
  where: Where,
  folder: string,
  platform: NodeJS.Platform,
): [string, string[]] | undefined {
  if (platform === "darwin")
    return where === "folder"
      ? ["open", [folder]]
      : [
          "open",
          [
            "-a",
            where === "editor" ? "Visual Studio Code" : "Terminal",
            folder,
          ],
        ];
  if (platform !== "linux") return undefined;
  if (where === "terminal") return ["x-terminal-emulator", []];
  return [where === "editor" ? "code" : "xdg-open", [folder]];
}

/**
 * Resolves when the program is there, and rejects with words for a person. A
 * program that stays open for a while counts as opened.
 */
export function openIn(where: Where, folder: string, wait = 4000) {
  return new Promise<void>((done, failed) => {
    const no = () =>
      failed(
        new Error(
          `${names[where]} could not be opened. The files are in ${folder}`,
        ),
      );
    const program = programFor(where, folder, process.platform);
    if (!program) return no();
    const child = spawn(program[0], program[1], {
      cwd: folder,
      detached: true,
      stdio: "ignore",
    });
    const timer = setTimeout(done, wait);
    child.once("error", () => {
      clearTimeout(timer);
      no();
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) done();
      else no();
    });
    child.unref();
  });
}
