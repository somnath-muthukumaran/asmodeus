import { Pool } from "pg";

// Kept over reloads while developing, so that connections do not pile up.
const kept = globalThis as { pool?: Pool };

/** The connections to the database, made when they are needed first. */
export function database(): Pool {
  if (!kept.pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set.");
    kept.pool = new Pool({ connectionString });
  }
  return kept.pool;
}
