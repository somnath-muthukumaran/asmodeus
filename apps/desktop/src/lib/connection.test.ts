import { expect, it } from "vitest";
import { connectionOf } from "./connection.ts";

const say = (online: boolean, server: boolean, alone: boolean) =>
  connectionOf({ online, server, alone });

it("says nothing when all is well", () => {
  expect(say(true, true, false)).toEqual({ state: "online" });
  expect(say(true, true, true)).toEqual({ state: "online" });
});

it("tells a team that is away from a computer without a network", () => {
  expect(say(true, false, false)).toMatchObject({
    state: "server_away",
    title: "The team server does not answer.",
    text: expect.stringContaining("your own agents go on"),
    wait: "Possible again when the server answers",
  });
  for (const server of [true, false]) {
    expect(say(false, server, false)).toMatchObject({
      state: "offline",
      title: "This computer is offline.",
      wait: "Possible again when you are online",
    });
  }
});

it("lets a person who works alone decide without a network", () => {
  const alone = say(false, true, true);
  expect(alone.text).toContain("read, write and decide");
  expect(alone.wait).toBeUndefined();
  // Their own server has ended: there is nobody to decide with, and no team.
  const away = say(true, false, true);
  expect(away.wait).toBeDefined();
  expect(`${away.title}${away.text}`).not.toContain("team");
});
