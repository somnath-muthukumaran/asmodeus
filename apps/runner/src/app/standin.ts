// Answers in the place of a service that cannot run here, with what its
// description says. Nothing of the service is run: the file is only read, and
// every answer is made from it.
import { createServer, type Server } from "node:http";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const at = (value: unknown, key: string) =>
  isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;

const deepest = 12;
const longestBody = 1_000_000;

/** Follows a reference inside the same file. Others are left alone. */
function follow(document: Json, value: unknown): unknown {
  let now = value;
  for (let n = 0; n < deepest; n++) {
    const ref = at(now, "$ref");
    if (typeof ref !== "string") return now;
    if (!ref.startsWith("#/")) return undefined;
    now = ref
      .slice(2)
      .split("/")
      .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
      .reduce<unknown>(at, document);
  }
  return undefined;
}

const texts: Record<string, string> = {
  "date-time": "2026-01-01T12:00:00Z",
  date: "2026-01-01",
  email: "somebody@example.com",
  uuid: "00000000-0000-4000-8000-000000000001",
  uri: "https://example.com",
};

/** A value that fits a schema: its example if it has one, else a made-up one. */
export function valueFor(document: Json, given: unknown, depth = 0): unknown {
  const schema = follow(document, given);
  if (!isObject(schema) || depth > deepest) return null;
  for (const key of ["example", "default", "const"])
    if (Object.hasOwn(schema, key)) return schema[key];
  for (const key of ["examples", "enum"]) {
    const list = schema[key];
    if (Array.isArray(list) && list.length) return list[0];
  }
  if (Array.isArray(schema.allOf)) {
    const parts = schema.allOf.map((one) => valueFor(document, one, depth + 1));
    return Object.assign({}, ...parts.filter(isObject));
  }
  for (const key of ["oneOf", "anyOf"]) {
    const list = schema[key];
    if (Array.isArray(list) && list.length)
      return valueFor(document, list[0], depth + 1);
  }
  const type = Array.isArray(schema.type)
    ? schema.type.find((one) => one !== "null")
    : schema.type;
  if (type === "object" || isObject(schema.properties))
    return Object.fromEntries(
      Object.entries(isObject(schema.properties) ? schema.properties : {}).map(
        ([name, one]) => [name, valueFor(document, one, depth + 1)],
      ),
    );
  if (type === "array")
    // Something that holds itself ends here.
    return depth > 6 ? [] : [valueFor(document, schema.items, depth + 1)];
  const least = typeof schema.minimum === "number" ? schema.minimum : 1;
  if (type === "integer") return Math.ceil(least);
  if (type === "number") return least;
  if (type === "boolean") return true;
  if (type === "string") return texts[String(schema.format)] ?? "text";
  return null;
}

/** The first part of each address, from the servers that the file names. */
function prefixes(document: Json) {
  const servers = Array.isArray(document.servers) ? document.servers : [];
  const all = servers.flatMap((one) => {
    const url = at(one, "url");
    if (typeof url !== "string") return [];
    const path = url.replace(/^[a-z]+:\/\/[^/]*/i, "").replace(/\/+$/, "");
    return path.startsWith("/") ? [path] : [];
  });
  if (typeof document.basePath === "string")
    all.push(document.basePath.replace(/\/+$/, ""));
  return [...all.filter(Boolean), ""];
}

/** Whether an address fits a described one, such as /orders/{id}. */
function fits(described: string, path: string) {
  const wanted = described.split("/");
  const given = path.split("/");
  return (
    wanted.length === given.length &&
    wanted.every(
      (part, i) => part === given[i] || (/\{.+\}/.test(part) && !!given[i]),
    )
  );
}

export interface Answer {
  status: number;
  type: string;
  body: string;
}

/** What the described service answers. */
export function answerFrom(
  document: Json,
  method: string,
  address: string,
): Answer {
  const json = "application/json";
  const no = (status: number, message: string) => ({
    status,
    type: json,
    body: JSON.stringify({ message }),
  });
  const path = address.split("?")[0]?.replace(/(.)\/+$/, "$1") ?? "/";
  const paths = isObject(document.paths) ? document.paths : {};
  // A fixed address counts more than one with a part that varies.
  const known = Object.keys(paths).sort(
    (a, b) => a.split("{").length - b.split("{").length,
  );
  const found = prefixes(document)
    .filter((prefix) => path.startsWith(prefix))
    .map((prefix) => path.slice(prefix.length) || "/")
    .flatMap((rest) => known.filter((one) => fits(one, rest)))[0];
  if (!found) return no(404, "The description does not have this address.");
  const operation = at(follow(document, paths[found]), method.toLowerCase());
  if (!isObject(operation))
    return no(405, "The description does not have this method.");
  const responses = isObject(operation.responses) ? operation.responses : {};
  const code =
    Object.keys(responses)
      .sort()
      .find((one) => one.startsWith("2")) ??
    (Object.hasOwn(responses, "default") ? "default" : undefined);
  if (!code) return { status: 204, type: json, body: "" };
  const status = /^\d{3}$/.test(code) ? Number(code) : 200;
  const response = follow(document, responses[code]);
  const content = at(response, "content");
  // The older kind of description has the schema right there.
  const old = at(response, "schema");
  if (!isObject(content))
    return old
      ? { status, type: json, body: JSON.stringify(valueFor(document, old)) }
      : { status, type: json, body: "" };
  const type =
    Object.keys(content).find((one) => /json/.test(one)) ??
    Object.keys(content)[0];
  if (!type) return { status, type: json, body: "" };
  const media = content[type];
  const examples = at(media, "examples");
  const first = isObject(examples)
    ? at(follow(document, Object.values(examples)[0]), "value")
    : undefined;
  const value =
    at(media, "example") ?? first ?? valueFor(document, at(media, "schema"));
  const written =
    typeof value === "string" && !/json/.test(type)
      ? value
      : JSON.stringify(value);
  return { status, type, body: written };
}

/** Listens on this computer only, until it is closed. */
export async function startStandIn(
  document: Json,
  port: number,
): Promise<{ close(): Promise<void> }> {
  const server: Server = createServer((request, response) => {
    const headers = {
      "access-control-allow-origin": request.headers.origin ?? "*",
      "access-control-allow-headers":
        request.headers["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "*",
    };
    let size = 0;
    request.on("data", (part: Buffer) => {
      size += part.length;
      if (size > longestBody) request.destroy();
    });
    request.on("error", () => {});
    request.on("end", () => {
      if (request.method === "OPTIONS")
        return void response.writeHead(204, headers).end();
      const { status, type, body } = answerFrom(
        document,
        request.method ?? "GET",
        request.url ?? "/",
      );
      response
        .writeHead(status, {
          ...headers,
          "content-type": type.replace(/[^\w/+.;= -]/g, ""),
        })
        .end(body);
    });
  });
  await new Promise<void>((done, failed) => {
    server.once("error", failed);
    server.listen(port, "localhost", done);
  });
  return {
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
