import { connect } from "node:net";
import { expect, test, vi } from "vitest";
import { mailValues, openMailbox, readEmail } from "./mailbox.ts";
import { pathOf } from "./played.ts";

const read = (...lines: string[]) =>
  readEmail(
    Buffer.from(lines.join("\r\n"), "utf8").toString("latin1"),
    "a@example.test",
    ["b@example.test"],
  );

test("a plain text is read, with letters of every language", () => {
  expect(
    read(
      "From: Shop <shop@example.test>",
      "Subject: =?UTF-8?B?w5xiZXI=?=",
      " =?UTF-8?Q?_uns?=",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "Gr=C3=BC=C3=9Fe http://localhost:3000/in?=",
      "token=3Dabc",
    ),
  ).toMatchObject({
    from: "Shop <shop@example.test>",
    subject: "Über uns",
    text: "Grüße http://localhost:3000/in?token=abc",
  });
  expect(read("Subject: Größe", "", "x")).toMatchObject({
    from: "a@example.test",
    subject: "Größe",
  });
});

const both = (first: string) => [
  'Content-Type: multipart/mixed; boundary="m1"',
  "",
  "--m1",
  "Content-Type: multipart/alternative; boundary=m2",
  "",
  "--m2",
  first,
  "",
  "Plain words",
  "--m2",
  "Content-Type: text/html; charset=utf-8",
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from(
    '<style>p{}</style><p>Hi &amp; <a href="http://localhost/in">log in</a></p><script>x()</script>',
  ).toString("base64"),
  "--m2--",
  "--m1",
  "Content-Type: application/pdf",
  "",
  "%PDF",
  "--m1--",
];

test("the plain part of an email is shown, else the words of its page", () => {
  expect(read(...both("Content-Type: text/plain")).text).toBe("Plain words");
  expect(read(...both("Content-Type: image/png")).text).toBe(
    "Hi & log in (http://localhost/in)",
  );
});

test("a very long email is cut", () => {
  expect(read("Subject: a", "", "a".repeat(9000)).text).toHaveLength(4001);
});

test("it takes any name and password, and keeps the last 20", async () => {
  const heard = vi.fn();
  const box = await openMailbox(heard);
  try {
    for (let i = 0; i < 22; i++) {
      const lines = [
        "EHLO app",
        ...(i % 2
          ? ["AUTH LOGIN", "bmFtZQ==", "c2VjcmV0"]
          : ["AUTH PLAIN AG5hbWUAc2VjcmV0"]),
        "MAIL FROM:<a@example.test> SIZE=9",
        "RCPT TO:<b@example.test>",
        "RCPT TO:<c@example.test>",
        "DATA",
        `Subject: ${i}\r\n\r\n..a point\r\n.`,
        "QUIT",
      ];
      await new Promise<void>((done, failed) => {
        const line = connect(box.port, "127.0.0.1");
        line.on("data", (said) => {
          // Several lines are one answer.
          if (/^250-/.test(String(said)) && !/250 /.test(String(said))) return;
          if (lines.length) line.write(`${lines.shift()}\r\n`);
        });
        line.on("error", failed);
        line.on("close", () => done());
      });
    }
    expect(heard).toHaveBeenCalledTimes(22);
    expect(box.emails()).toHaveLength(20);
    expect(box.emails()[0]).toMatchObject({
      subject: "21",
      sentTo: ["b@example.test", "c@example.test"],
      text: ".a point",
    });
    expect(JSON.stringify(box.emails())).not.toContain("secret");
  } finally {
    box.close();
  }
});

test("an app finds the mailbox by the usual names", () => {
  expect(mailValues(2525)).toMatchObject({
    SMTP_URL: "smtp://127.0.0.1:2525",
    MAIL_HOST: "127.0.0.1",
    EMAIL_PORT: "2525",
  });
});

test.each([
  [["app/api/webhooks/stripe/route.ts"], "/api/webhooks/stripe"],
  [["src/app/(shop)/webhook/route.js"], "/webhook"],
  [["pages/api/stripe-webhook.ts"], "/api/stripe-webhook"],
  [["app/webhooks/[id]/route.ts", "app/page.tsx"], "/webhooks/stripe"],
])("%s takes messages at %s", (files, path) => {
  expect(pathOf(files)).toBe(path);
});
