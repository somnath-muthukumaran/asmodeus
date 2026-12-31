// Brings the database up to date: runs each file in migrations/ once, in order.
import { readdir, readFile } from "node:fs/promises";
import { Client } from "pg";

const folder = new URL("../migrations/", import.meta.url);
const client = new Client({ connectionString: process.env.DATABASE_URL });
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
await client.connect();
try {
  await client.query("begin");
  // Two that run at the same time wait for each other.
  await client.query("select pg_advisory_xact_lock(1)");
  await client.query(
    "create table if not exists migrations (name text primary key, done_at timestamptz not null default now())",
  );
  const { rows } = await client.query<{ name: string }>(
    "select name from migrations",
  );
  const done = new Set(rows.map((row) => row.name));
  const files = (await readdir(folder)).filter((name) => name.endsWith(".sql"));
  for (const name of files.sort()) {
    if (done.has(name)) continue;
    await client.query(await readFile(new URL(name, folder), "utf8"));
    await client.query("insert into migrations (name) values ($1)", [name]);
    console.log(`Done: ${name}`);
  }
  await client.query("commit");
} finally {
  await client.end();
}
