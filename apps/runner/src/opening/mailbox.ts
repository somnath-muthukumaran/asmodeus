// Takes the emails of an app that is being tried. Nothing is sent to anybody:
// they are kept in memory and shown to the person who has the app open.
import { randomUUID } from "node:crypto";
import { type AddressInfo, createServer, type Socket } from "node:net";
import type { CaughtEmail } from "@asmodeus/contracts";

const largest = 5_000_000;
const most = 20;
const longest = 4000;

/** What an app is given instead of a mail server of its own, by usual names. */
export const mailValues = (port: number): Record<string, string> => {
  const values: Record<string, string> = {
    EMAIL_SERVER: `smtp://127.0.0.1:${port}`,
    MAILER_DSN: `smtp://127.0.0.1:${port}`,
  };
  for (const name of ["SMTP", "MAIL", "EMAIL"])
    Object.assign(values, {
      [`${name}_URL`]: `smtp://127.0.0.1:${port}`,
      [`${name}_HOST`]: "127.0.0.1",
      [`${name}_PORT`]: String(port),
      [`${name}_SECURE`]: "false",
      [`${name}_USER`]: "",
      [`${name}_USERNAME`]: "",
      [`${name}_PASS`]: "",
      [`${name}_PASSWORD`]: "",
      [`${name}_FROM`]: "app@example.test",
    });
  return values;
};

const bytes = (text: string) => Buffer.from(text, "latin1");
function decoded(body: string, how = "", charset = "utf-8") {
  let raw = bytes(body);
  if (/base64/i.test(how)) raw = Buffer.from(body, "base64");
  if (/quoted-printable/i.test(how))
    raw = bytes(
      body
        .replace(/=\r?\n/g, "")
        .replace(/=([0-9A-F]{2})/gi, (_, hex) =>
          String.fromCharCode(Number.parseInt(hex, 16)),
        ),
    );
  try {
    return new TextDecoder(charset).decode(raw);
  } catch {
    return raw.toString("utf8");
  }
}
/** Words in a header that are not plain letters. */
const words = (text: string) => {
  const coded = /=\?([\w-]+)\?([bq])\?([^?]*)\?=/gi;
  if (!coded.test(text)) return decoded(text);
  return text
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(coded, (_, charset, how, body) =>
      /b/i.test(how)
        ? decoded(body, "base64", charset)
        : decoded(body.replaceAll("_", " "), "quoted-printable", charset),
    );
};

function parts(message: string) {
  const at = /\r?\n\r?\n/.exec(message);
  const top = at ? message.slice(0, at.index) : message;
  const headers = new Map<string, string>();
  for (const line of top.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const [, name, value] = /^([\w-]+):\s*(.*)$/.exec(line) ?? [];
    if (name && !headers.has(name.toLowerCase()))
      headers.set(name.toLowerCase(), value ?? "");
  }
  return { headers, body: at ? message.slice(at.index + at[0].length) : "" };
}

/** The text a person reads. That of a page only when there is no plain one. */
function textOf(message: string, depth = 0): { plain?: string; page?: string } {
  const { headers, body } = parts(message);
  const type = headers.get("content-type") ?? "text/plain";
  const mark = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (/^multipart\//i.test(type) && mark && depth < 5) {
    const found: { plain?: string; page?: string } = {};
    for (const one of `\r\n${body}`.split(`\n--${mark}`).slice(1)) {
      if (one.startsWith("--")) break;
      const { plain, page } = textOf(one.replace(/^[^\n]*\n/, ""), depth + 1);
      if (plain !== undefined) found.plain ??= plain;
      if (page !== undefined) found.page ??= page;
    }
    return found;
  }
  if (!/^text\//i.test(type)) return {};
  const text = decoded(
    body,
    headers.get("content-transfer-encoding"),
    /charset="?([\w-]+)/i.exec(type)?.[1],
  );
  return /^text\/html/i.test(type) ? { page: text } : { plain: text };
}

/** Without tags. The address of a link stays, because it is what one presses. */
const withoutTags = (page: string) =>
  page
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(
      /<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
      (_, link, text) => `${text} (${link})`,
    )
    .replace(/<(br|\/p|\/div|\/h\d|\/li|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n\s*\n\s*/g, "\n\n");

export function readEmail(
  message: string,
  from: string,
  sentTo: string[],
): CaughtEmail {
  const { headers } = parts(message);
  const { plain, page } = textOf(message);
  const text = (plain ?? withoutTags(page ?? "")).trim();
  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    from: words(headers.get("from") ?? from).slice(0, 300),
    sentTo: sentTo.slice(0, 20).map((one) => one.slice(0, 300)),
    subject: words(headers.get("subject") ?? "").slice(0, 300),
    text: text.length > longest ? `${text.slice(0, longest)}…` : text,
  };
}

export interface Mailbox {
  port: number;
  /** The newest first. */
  emails(): CaughtEmail[];
  close(): void;
}

export async function openMailbox(heard: () => void): Promise<Mailbox> {
  const emails: CaughtEmail[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.setEncoding("latin1");
    const say = (line: string) => socket.write(`${line}\r\n`);
    let waiting = "";
    let from = "";
    let sentTo: string[] = [];
    let message: string[] | undefined;
    /** Answers that are still to come when a name and a password are asked for. */
    let secrets = 0;
    const line = (text: string): unknown => {
      if (message) {
        if (text !== ".")
          return message.push(text.startsWith(".") ? text.slice(1) : text);
        emails.unshift(readEmail(message.join("\r\n"), from, sentTo));
        emails.length = Math.min(emails.length, most);
        message = undefined;
        sentTo = [];
        say("250 Kept");
        return heard();
      }
      if (secrets > 0) {
        secrets--;
        return say(secrets ? "334 UGFzc3dvcmQ6" : "235 Welcome");
      }
      const [word = ""] = text.split(" ");
      const address = /<([^>]*)>/.exec(text)?.[1] ?? "";
      switch (word.toUpperCase()) {
        case "EHLO":
          say("250-localhost");
          say("250-AUTH PLAIN LOGIN");
          return say("250 8BITMIME");
        case "HELO":
          return say("250 localhost");
        case "AUTH":
          // Any name and password is right. They are not kept.
          if (/^AUTH LOGIN$/i.test(text)) secrets = 2;
          else if (/^AUTH (PLAIN|LOGIN)$/i.test(text.trim())) secrets = 1;
          else if (/^AUTH LOGIN \S/i.test(text)) secrets = 1;
          return say(
            secrets === 2
              ? "334 VXNlcm5hbWU6"
              : secrets
                ? "334 "
                : "235 Welcome",
          );
        case "MAIL":
          from = address;
          sentTo = [];
          return say("250 Yes");
        case "RCPT":
          if (sentTo.length < 100) sentTo.push(address);
          return say("250 Yes");
        case "DATA":
          if (!sentTo.length) return say("503 Nobody is named");
          message = [];
          return say("354 Go on");
        case "RSET":
          sentTo = [];
          return say("250 Yes");
        case "NOOP":
          return say("250 Yes");
        case "QUIT":
          say("221 Bye");
          return socket.end();
        default:
          return say("502 Not known");
      }
    };
    let size = 0;
    socket.on("data", (chunk: string) => {
      size = message ? size + chunk.length : 0;
      if (size > largest || waiting.length > largest) {
        socket.destroy();
        return;
      }
      const lines = (waiting + chunk).split("\n");
      waiting = lines.pop() ?? "";
      for (const one of lines) line(one.replace(/\r$/, ""));
    });
    say("220 localhost");
  });
  await new Promise<void>((done, failed) => {
    server.on("error", failed);
    server.listen(0, "127.0.0.1", done);
  });
  return {
    port: (server.address() as AddressInfo).port,
    emails: () => [...emails],
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
