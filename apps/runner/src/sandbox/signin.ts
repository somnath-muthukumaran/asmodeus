// Where each tool keeps its own sign-in. The runner never opens these files and
// never asks the keychain. It only lets the one tool reach its own place.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ToolKey } from "../providers/types.ts";
import type { SignInPlace } from "./types.ts";

export function signInPlace(
  tool: ToolKey,
  person: string,
  system: NodeJS.Platform = process.platform,
  there: (path: string) => boolean = existsSync,
): SignInPlace {
  const at = (path: string) => ({ real: join(person, path), inHome: path });
  if (tool === "codex")
    return { files: [at(".codex/auth.json")], keychain: false };
  if (tool === "opencode") {
    const data = ".local/share/opencode";
    // Older versions had a file of their own, newer ones use their database.
    const database = `${data}/opencode.db`;
    return there(join(person, database))
      ? { files: [{ ...at(database), database: true }], keychain: false }
      : { files: [at(`${data}/auth.json`)], keychain: false };
  }
  if (system === "darwin")
    return {
      files: [at("Library/Keychains/login.keychain-db")],
      keychain: true,
    };
  return { files: [at(".claude/.credentials.json")], keychain: false };
}
