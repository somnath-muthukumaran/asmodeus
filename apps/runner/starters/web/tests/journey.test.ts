// What a person does first: sign up, log out, log in. It uses the app that runs
// on PORT, or starts one. Without a database it is left out.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const skip = process.env.DATABASE_URL ? false : "DATABASE_URL is not set";
const port = process.env.PORT ?? "3000";
const address = `http://localhost:${port}`;
let end = () => {};

const works = () =>
  fetch(`${address}/health`).then(
    (answer) => answer.ok,
    () => false,
  );

before(async () => {
  if (skip || (await works())) return;
  const app = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "dev", "--port", port],
    { stdio: "ignore" },
  );
  end = () => app.kill();
  for (let i = 0; i < 120 && !(await works()); i++) await sleep(500);
  assert.ok(await works(), "The app did not start.");
});
after(() => end());

const send = (fields: Record<string, string>, headers = {}) =>
  fetch(`${address}/session`, {
    method: "POST",
    redirect: "manual",
    headers: { origin: address, ...headers },
    body: new URLSearchParams(fields),
  });
const home = async (cookie = "") =>
  (await fetch(address, { headers: { cookie } })).text();
const cookieOf = (answer: Response) =>
  answer.headers.getSetCookie()[0]?.split(";")[0] ?? "";

test("a person signs up, logs out and logs in", { skip }, async () => {
  const email = `ada-${Date.now()}@example.com`;
  const account = { email, password: "a long password" };
  assert.match(await home(), /Sign up/);

  const signedUp = await send({ ...account, do: "sign-up" });
  assert.equal(signedUp.headers.get("location"), "/");
  const cookie = cookieOf(signedUp);
  assert.ok((await home(cookie)).includes(email));

  await send({ do: "log-out" }, { cookie });
  assert.ok(!(await home(cookie)).includes(email));

  const wrong = await send({
    ...account,
    password: "another one!",
    do: "log-in",
  });
  assert.equal(wrong.headers.get("location"), "/login?wrong=person");
  assert.equal(cookieOf(wrong), "");

  const loggedIn = await send({ ...account, do: "log-in" });
  assert.ok((await home(cookieOf(loggedIn))).includes(email));

  const again = await send({ ...account, do: "sign-up" });
  assert.equal(again.headers.get("location"), "/signup?wrong=person");
});

test("a form of another site changes nothing", { skip }, async () => {
  const answer = await send(
    { do: "log-out" },
    { origin: "http://elsewhere.example" },
  );
  assert.equal(answer.status, 403);
});
