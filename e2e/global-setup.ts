import { rmSync } from "node:fs";
import { buildPrograms, newFolder } from "./programs.ts";

/** Builds once for all tests, and removes it at the end. */
export default function setUp() {
  const programs = newFolder("programs");
  buildPrograms(programs);
  process.env.ASMODEUS_PROGRAMS = programs;
  return () => rmSync(programs, { recursive: true, force: true });
}
