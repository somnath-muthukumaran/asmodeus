// Answers a message as the runner does, with words of the test. No coding tool.
import type { components } from "@asmodeus/contracts";
import type { App } from "./fixtures.ts";

type Schemas = components["schemas"];
export type Wish = Schemas["SortedWish"];

export async function answerMessage(app: App, wishes: Wish[]) {
  const post = async (path: string, body: unknown, token?: string) => {
    const response = await fetch(new URL(path, app.url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${app.session}`,
        ...(token && { "Job-Token": token }),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(await response.text());
    return response.status === 204 ? undefined : response.json();
  };
  const take: Schemas["TakeMessage"] = {
    versions: { base: "1", skills: "1", rules: "1" },
    tools: [
      {
        tool: "opencode",
        ready: true,
        usedUp: false,
        models: { small: "made-up", standard: "made-up" },
      },
    ],
  };
  const until = Date.now() + 10_000;
  let work: Schemas["MessageWork"] | undefined;
  while (!work) {
    if (Date.now() > until) throw new Error("No message waits.");
    work = await post("/messages/take", take);
    if (!work) await new Promise((done) => setTimeout(done, 100));
  }
  const answer: Schemas["MessageAnswer"] = { wishes, usage: [] };
  await post(`/messages/${work.messageId}/answer`, answer, work.token);
}
