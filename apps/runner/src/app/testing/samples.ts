// Three small apps: a website with a database, a command line tool, and a page
// with two services behind it, each in a repository of its own.
import type { RunRecipe } from "@asmodeus/contracts";
import type { Files } from "./checkout.ts";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export const website: Files = {
  "package.json": json({
    type: "module",
    dependencies: { pg: "8.16.3" },
  }),
  "migrations/1.sql":
    "create table notes (id serial primary key, text text not null);\n",
  "migrations/2.sql":
    "alter table notes add column done boolean not null default false;\n",
  "migrate.js": `
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
const db = new pg.Client(process.env.DATABASE_URL);
await db.connect();
for (const name of readdirSync("migrations").sort()) {
  await db.query(readFileSync("migrations/" + name, "utf8"));
  console.log("migrated " + name);
}
await db.end();
`,
  "server.js": `
import { createServer } from "node:http";
import { connect } from "node:net";
import pg from "pg";
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
// An address that somebody wrote into the code.
const fixed = Number(process.env.FIXED_PORT);
if (fixed)
  connect(fixed, "127.0.0.1")
    .on("connect", () => console.log("reached the fixed address"))
    .on("error", (error) => console.log("fixed address: " + error.code));
createServer(async (request, response) => {
  if (request.method === "POST") {
    await db.query("insert into notes (text) values ($1)", [
      request.url.slice(1),
    ]);
  }
  const { rows } = await db.query("select text, done from notes order by id");
  response.end(JSON.stringify(rows));
}).listen(process.env.PORT);
`,
  "test.js": `
import { connect } from "node:net";
import pg from "pg";
const db = new pg.Client(process.env.DATABASE_URL);
await db.connect();
await db.query("select done from notes");
const user = await db.query("select rolsuper from pg_roles where rolname = current_user");
console.log("superuser " + user.rows[0].rolsuper);
console.log("other setting " + process.env.REPORTS_URL);
const fixed = Number(process.env.FIXED_PORT);
if (fixed)
  await new Promise((done) =>
    connect(fixed, "127.0.0.1").on("connect", done).on("error", done),
  );
await db.end();
`,
};

export const websiteRecipe: RunRecipe = {
  parts: [
    {
      repositoryId: "website",
      kind: "opens",
      install: "npm install --no-audit --no-fund",
      start: "node server.js",
      address: "http://localhost:{port}",
      readyWhen: "/",
      tests: "node test.js",
      settings: ["DATABASE_URL", "REPORTS_URL", "FIXED_PORT"],
      database: {
        kind: "postgres",
        setting: "DATABASE_URL",
        migrate: "node migrate.js",
      },
    },
  ],
};

export const tool: Files = {
  "tool.js": `
console.log("2 + 3 = " + (2 + 3));
console.log("token " + process.env.TOKEN);
process.exitCode = 3;
`,
  "test.js": `
console.log("the tool is fine");
`,
};

export const toolRecipe: RunRecipe = {
  parts: [
    {
      repositoryId: "tool",
      kind: "command",
      start: "node tool.js",
      tests: "node test.js",
      settings: ["TOKEN"],
    },
  ],
};

export const python: Files = {
  "app.py": `
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

class Answer(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"python")

print("listening", flush=True)
HTTPServer(("127.0.0.1", int(os.environ["PORT"])), Answer).serve_forever()
`,
};

export const go: Files = {
  "go.mod": "module example.test/api\n\ngo 1.22\n",
  "main.go": `package main

import (
	"fmt"
	"io"
	"net/http"
	"os"
)

func main() {
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		answer, err := http.Get(os.Getenv("WORKER_URL"))
		if err != nil {
			http.Error(w, err.Error(), 502)
			return
		}
		defer answer.Body.Close()
		text, _ := io.ReadAll(answer.Body)
		fmt.Fprintf(w, "go and %s", text)
	})
	fmt.Println(http.ListenAndServe("127.0.0.1:"+os.Getenv("PORT"), nil))
}
`,
};

export const page: Files = {
  "package.json": json({
    type: "module",
    dependencies: { react: "19.2.0", "react-dom": "19.2.0", vite: "7.1.12" },
  }),
  "index.html": `<!doctype html>
<div id="root"></div>
<script type="module" src="/src/main.jsx"></script>
`,
  "src/main.jsx": `import { createElement, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

function Page() {
  const [text, setText] = useState("");
  useEffect(() => {
    fetch("/api/").then((r) => r.text()).then(setText);
  }, []);
  return createElement("h1", null, text);
}
createRoot(document.getElementById("root")).render(createElement(Page));
`,
  "vite.config.js": `export default {
  server: { proxy: { "/api": { target: process.env.API_URL } } },
};
`,
};

export const servicesRecipe: RunRecipe = {
  parts: [
    {
      repositoryId: "worker",
      kind: "opens",
      start: "python3 app.py",
      readyWhen: "listening",
      settings: [],
    },
    {
      repositoryId: "api",
      kind: "opens",
      install: "CGO_ENABLED=0 go build -o server .",
      start: "./server",
      settings: [],
      needs: [{ repositoryId: "worker", setting: "WORKER_URL" }],
    },
    {
      repositoryId: "page",
      kind: "opens",
      install: "npm install --no-audit --no-fund",
      start: "npx vite --port {port} --strictPort",
      readyWhen: "/",
      settings: [],
      needs: [{ repositoryId: "api", setting: "API_URL" }],
    },
  ],
};
