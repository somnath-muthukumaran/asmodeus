// A test walks the app like a person: `as("kavya")` or `alone()` gives a page
// that is signed in to a server with a fresh copy of the sample.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { test as base, type Page } from "playwright/test";
import {
  fill,
  type Name,
  newFolder,
  servePages,
  startServer,
} from "./programs.ts";

export type { Name };

export interface App {
  page: Page;
  url: string;
  /** The session of the person of the page. */
  session: string;
  data: string;
}

export const test = base.extend<
  { as: (name: Name) => Promise<App>; alone: () => Promise<App> },
  { pages: string }
>({
  pages: [
    // Playwright reads the names of this pattern, and there are none.
    // biome-ignore lint/correctness/noEmptyPattern: it has to be a pattern.
    async ({}, use) => {
      const pages = await servePages();
      await use(pages.url);
      await pages.stop();
    },
    { scope: "worker" },
  ],
  as: async ({ page, pages }, use) => {
    const opened = opener(page, pages);
    await use((name) => opened.open(name, false));
    await opened.close();
  },
  alone: async ({ page, pages }, use) => {
    const opened = opener(page, pages);
    await use(() => opened.open("niklaus", true));
    await opened.close();
  },
});

function opener(page: Page, pages: string) {
  const ends: (() => unknown)[] = [];
  return {
    async open(name: Name, alone: boolean): Promise<App> {
      const programs = process.env.ASMODEUS_PROGRAMS as string;
      const folder = newFolder("e2e");
      ends.push(() => rmSync(folder, { recursive: true, force: true }));
      const people = fill(programs, folder, alone);
      const person = people[name];
      const owner = people.niklaus;
      if (!person || !owner) throw new Error(`${name} is not in the sample.`);
      const data = join(folder, "data");
      // The server keeps the secret as the session of the first Owner.
      const server = await startServer(programs, data, owner.session, pages);
      ends.push(server.stop);
      await page.addInitScript(
        (state) => {
          (globalThis as { asmodeusTest?: unknown }).asmodeusTest = state;
        },
        { state: "ready", url: server.url, secret: person.session },
      );
      await page.goto(pages);
      return { page, url: server.url, session: person.session, data };
    },
    // The server ends before its folder goes.
    async close() {
      for (const end of ends.reverse()) await end();
    },
  };
}

export { expect } from "playwright/test";
