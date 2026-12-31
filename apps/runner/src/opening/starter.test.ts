// A payment and an email in a product that was made with the starter.
import { readFile, rm } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import type { OpeningReport, OpeningWork } from "@asmodeus/contracts";
import { expect, test, vi } from "vitest";
import { hasDocker } from "../app/database.ts";
import { foldersOf, readComputer } from "../computer.ts";
import { makeProduct } from "../connect/product.ts";
import { lookAt } from "../connect/read.ts";
import { run, temporary, write } from "../connect/testing.ts";
import { spaceReady } from "../sandbox/ready.ts";
import { createOpener } from "./index.ts";

const service = "api.stripe.com";
const online = await new Promise<boolean>((done) => {
  const socket = connect({ host: service, port: 443 });
  socket.setTimeout(3000, () => socket.destroy(new Error("late")));
  socket.on("connect", () => {
    socket.destroy();
    done(true);
  });
  socket.on("error", () => done(false));
});
const { ready } = await spaceReady();
const possible = ready && online && (await hasDocker(process.env));

/** What a ticket would add. The key is made up, so nothing is ever paid. */
const added = {
  ".env.example":
    "DATABASE_URL=\nSTRIPE_SECRET_KEY=\nSTRIPE_WEBHOOK_SECRET=\nSMTP_URL=\n",
  "app/pay/route.ts": `export const dynamic = "force-dynamic";
export async function GET() {
  const answer = await fetch("https://${service}/v1/payment_intents", {
    method: "POST",
    headers: { authorization: \`Bearer \${process.env.STRIPE_SECRET_KEY}\` },
    body: new URLSearchParams({ amount: "2000", currency: "eur" }),
  });
  const { error } = await answer.json();
  const elsewhere = await fetch("https://example.com").then(() => "reached", () => "closed");
  return Response.json({ status: answer.status, said: error?.message, elsewhere });
}
`,
  "app/webhooks/stripe/route.ts": `import { createHmac } from "node:crypto";
import { connect } from "node:net";

function mail(text: string) {
  const { hostname, port } = new URL(process.env.SMTP_URL ?? "");
  const lines = ["HELO shop", "MAIL FROM:<shop@example.test>", "RCPT TO:<ada@example.com>", "DATA",
    \`Subject: Your payment\\r\\n\\r\\n\${text}\\r\\n.\`, "QUIT"];
  return new Promise<void>((done, failed) => {
    const line = connect(Number(port), hostname);
    line.on("data", () => { const next = lines.shift(); if (next) line.write(\`\${next}\\r\\n\`); });
    line.on("close", () => done()).on("error", failed);
  });
}

export async function POST(request: Request) {
  const body = await request.text();
  const [, time, given] = /t=(\\d+),v1=(\\w+)/.exec(request.headers.get("stripe-signature") ?? "") ?? [];
  const right = createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET ?? "").update(\`\${time}.\${body}\`).digest("hex");
  if (given !== right) return new Response("No", { status: 400 });
  await mail(\`Thank you for \${JSON.parse(body).data.object.amount_received / 100} euro.\`);
  return new Response("Yes");
}
`,
};

test.skipIf(!possible)(
  "a payment is asked for, its message is played, and the email lands here",
  async () => {
    const root = await temporary();
    const data = join(root, "data");
    const computer = await readComputer();
    const place = await makeProduct(
      "~/shop",
      { name: "Shop", about: "Pots.", starter: true, needs: ["node"] },
      { computer, env: process.env, home: root },
    );
    await write(place, added);
    run(place, "add", "-A");
    run(place, "commit", "-qm", "Payments");
    const [found] = await lookAt(place, { data, computer, home: root });
    if (!found) throw new Error("There is no code.");
    const takes: OpeningWork[] = [
      {
        id: "a",
        do: "open",
        repositories: [
          { id: "web", appId: "shop", name: "Shop", place, mainBranch: "main" },
        ],
        commits: [
          { repositoryId: "web", commit: run(place, "rev-parse", "HEAD") },
        ],
        recipe: {
          parts: [
            {
              repositoryId: "web",
              kind: "opens",
              install: found.run.install,
              start: found.run.start,
              database: found.run.database,
              settings: found.run.settings,
            },
          ],
        },
      } as unknown as OpeningWork,
    ];
    const key = ["sk", "test", "madeUpAndNeverValid7391"].join("_");
    const reports: OpeningReport[] = [];
    const opener = await createOpener({
      data,
      env: process.env,
      server: {
        takeOpening: async () => takes.shift(),
        reportOpening: async (_, one) => void reports.push(one),
      },
      keys: () => [{ name: "STRIPE_SECRET_KEY", value: key, host: service }],
      toolchains: foldersOf(computer),
      idle: 50,
    });
    const now = (check: (one: OpeningReport) => void, timeout: number) =>
      vi.waitFor(
        () => {
          const last = reports.at(-1) as OpeningReport;
          check(last);
          return last;
        },
        { timeout, interval: 100 },
      );
    try {
      const opened = await now(
        (one) => expect(one?.reached, JSON.stringify(one)).toBe("open"),
        120_000,
      );
      expect(opened.missing).toEqual([]);
      expect(opened.messages?.path).toBe("/webhooks/stripe");
      const answer = await fetch(`${opened.address}/pay`);
      const paid = (await answer.json()) as { said: string };
      // The service itself says that it knows no such key, and its last signs.
      expect(paid).toMatchObject({ status: 401, elsewhere: "closed" });
      expect(paid.said).toMatch(/Invalid API Key.*7391/);
      takes.push({
        id: "a",
        do: "play",
        play: { sample: "paid", path: "/webhooks/stripe" },
        repositories: [],
        commits: [],
      });
      const { emails, messages } = await now(
        (one) => expect(one.messages?.last).toBeDefined(),
        30_000,
      );
      expect(messages?.last).toEqual({ sample: "paid", code: 200 });
      expect(emails?.[0]).toMatchObject({
        sentTo: ["ada@example.com"],
        subject: "Your payment",
        text: "Thank you for 20 euro.",
      });
      expect(JSON.stringify(reports)).not.toContain(key);
      expect(await readFile(join(place, ".env.example"), "utf8")).not.toContain(
        key,
      );
    } finally {
      await opener.close();
      await rm(root, { recursive: true, force: true });
    }
  },
  240_000,
);
