// A drawn screen under the content rules of the app window and of the server.
import { readFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "../fixtures.ts";

const read = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const inApp: string = JSON.parse(read("apps/desktop/src-tauri/tauri.conf.json"))
  .app.security.csp;
const closed =
  /closedFrame = "(.*)"/.exec(read("apps/server/internal/api/api.go"))?.[1] ??
  "";

async function serve(answer: RequestListener) {
  const server = createServer(answer).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}` };
}

test("a drawn screen shows itself, runs nothing and asks for nothing", async ({
  page,
}) => {
  const asked: string[] = [];
  const screen = await serve((request, response) => {
    asked.push(request.url ?? "");
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Content-Security-Policy", closed);
    response.end(`<style>h1 { color: rgb(1, 2, 3); }</style>
      <meta http-equiv="refresh" content="0;url=/moved">
      <h1>Drawn</h1><img src="/picture"><link rel="stylesheet" href="/style">
      <script>document.querySelector("h1").textContent = "Ran"; fetch("/net");</script>`);
  });
  const app = await serve((_, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Content-Security-Policy", inApp);
    response.end(`<iframe sandbox="" src="${screen.url}/shown"></iframe>`);
  });
  await page.goto(app.url);
  const title = page.frameLocator("iframe").locator("h1");
  await expect(title).toHaveText("Drawn");
  await expect(title).toHaveCSS("color", "rgb(1, 2, 3)");
  await page.waitForTimeout(500);
  await expect(title).toHaveText("Drawn");
  expect(asked).toEqual(["/shown"]);
  screen.server.close();
  app.server.close();
});
