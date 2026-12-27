// The network breaks in the middle of each kind of action, before the server
// has heard of it or after it has answered. In the end each is done once.
import type {
  App,
  Attachment,
  Decision,
  Document,
  Idea,
  Ticket,
} from "@asmodeus/contracts";
import type { Page } from "playwright/test";
import { expect, test } from "../fixtures.ts";

type Lib = typeof import("../../apps/desktop/src/lib/outbox.ts") &
  typeof import("../../apps/desktop/src/app/api.ts");

/** Does something in the page with the outbox of the app. */
const act = (
  page: Page,
  url: string,
  session: string,
  kind: "command" | "change",
  path: string,
  body: Record<string, unknown>,
) =>
  page.evaluate(
    async ([url, session, kind, path, body]) => {
      const at = ["/src/lib/outbox.ts", "/src/app/api.ts"];
      const [{ Outbox }, { createApi }] = (await Promise.all(
        at.map((one) => import(one)),
      )) as [Lib, Lib];
      const box = new Outbox(createApi(url, session), "test", () => {});
      box.start();
      // The app does this as soon as the connection is back.
      const back = setInterval(box.flush, 200);
      const answer =
        kind === "command"
          ? box.command(path, body, "It")
          : box.change(path, body as { revision: number }, "It");
      const got = (await answer) as Record<string, unknown>;
      clearInterval(back);
      return got;
    },
    [url, session, kind, path, body] as const,
  );

for (const how of ["before it arrives", "after it was done"] as const)
  test(`each action is done once when the network breaks ${how}`, async ({
    as,
  }) => {
    const { page, url, session } = await as("niklaus");
    const get = async <T>(path: string) => {
      const answer = await fetch(url + path, {
        headers: { Authorization: `Bearer ${session}` },
      });
      return (await answer.json()) as T;
    };
    const shaped = async () =>
      (await get<Idea[]>("/ideas")).find((one) => one.number === "IDEA-7")?.id;
    const budget = async () => {
      const tickets = await get<Ticket[]>("/tickets");
      const id = tickets.find((one) => one.number === "PAY-135")?.id;
      const cards = await get<Decision[]>(
        `/decisions?itemKind=ticket&itemId=${id}`,
      );
      return cards.find((one) => one.kind === "budget") as Decision;
    };
    let broken = 0;
    /** The first request to this path meets a broken network. */
    const breakOnce = async (path: string) => {
      let first = true;
      await page.route(url + path, async (route) => {
        if (route.request().method() === "OPTIONS" || !first) {
          return route.continue();
        }
        first = false;
        broken += 1;
        if (how === "after it was done") await route.fetch();
        return route.abort("connectionreset");
      });
    };

    const [app] = await get<App[]>("/apps");
    const appId = app?.id;
    for (const [path, body] of [
      ["/ideas", { appId, title: "Once only" }],
      ["/tickets", { appId, title: "Once only", kind: "bug" }],
      ["/releases", { appId, name: "Once only" }],
    ] as const) {
      const before = (await get<unknown[]>(path)).length;
      await breakOnce(path);
      const made = await act(page, url, session, "command", path, body);
      expect(made.number, path).toBeTruthy();
      expect(await get<unknown[]>(path), path).toHaveLength(before + 1);
    }

    const ideas = await get<Idea[]>("/ideas");
    const idea = ideas.find((one) => one.title === "Once only") as Idea;
    await breakOnce(`/ideas/${idea.id}`);
    const changed = await act(
      page,
      url,
      session,
      "change",
      `/ideas/${idea.id}`,
      { revision: idea.revision, title: "Changed once" },
    );
    expect(changed).toMatchObject({
      title: "Changed once",
      revision: idea.revision + 1,
    });

    const item = { itemKind: "idea", itemId: idea.id };
    for (const path of ["/commands/start", "/commands/pause"]) {
      await breakOnce(path);
      await act(page, url, session, "command", path, item);
    }
    const mine = `/decisions?itemKind=idea&itemId=${idea.id}`;
    expect((await get<Decision[]>(mine)).length).toBeLessThan(2);

    const text = (
      await get<Document[]>(`/documents?itemKind=idea&itemId=${await shaped()}`)
    ).find((one) => one.state === "in_review") as Document;
    const write = async (content: string) => {
      const { revision } = await get<Document>(`/documents/${text.id}`);
      const path = "/commands/change-document";
      const body = { documentId: text.id, revision, content };
      await act(page, url, session, "command", path, body);
      const now = await get<Document>(`/documents/${text.id}`);
      expect(now.content).toBe(content);
      return now.revision - revision;
    };
    await breakOnce("/commands/change-document");
    const steps = await write("# Changed once");
    // As many steps as over a network that holds.
    expect(steps).toBe(await write("# Changed again"));

    const card = await budget();
    await breakOnce("/commands/decide");
    await act(page, url, session, "command", "/commands/decide", {
      decisionId: card.id,
      answer: "yes",
      versions: card.versions,
      commits: card.commits,
    });
    const decided = await get<Decision>(`/decisions/${card.id}`);
    expect(decided.state).not.toBe("waiting");
    expect(decided.signatures).toHaveLength(1);

    await breakOnce("/attachments/link");
    const body = { ...item, link: "https://example.com/once", forAgent: false };
    // No command: the app says that it failed, and the person tries again.
    const link = () =>
      page.evaluate(
        async ([url, session, body]) => {
          const at = "/src/app/api.ts";
          const { createApi } = (await import(at)) as Lib;
          await createApi(url, session).request("/attachments/link", {
            method: "POST",
            body,
          });
        },
        [url, session, body] as const,
      );
    await expect(link()).rejects.toThrow();
    await link();
    const linked = `/attachments?itemKind=idea&itemId=${idea.id}`;
    expect(await get<Attachment[]>(linked)).toHaveLength(1);
    expect(broken).toBe(9);
  });
