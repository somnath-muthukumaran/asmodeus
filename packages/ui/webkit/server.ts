import { join } from "node:path";
import { createServer } from "vite";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    gallery: string;
  }
}

/** Serves the gallery on a free port of this computer. */
export default async function setup(project: TestProject) {
  const server = await createServer({
    root: join(import.meta.dirname, "..", "gallery"),
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
  });
  await server.listen();
  project.provide("gallery", server.resolvedUrls?.local[0] ?? "");
  return () => server.close();
}
