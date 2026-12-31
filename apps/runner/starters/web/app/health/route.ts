import { database } from "../../lib/database.ts";

export const dynamic = "force-dynamic";

/** Says whether the app and its database work. */
export async function GET(): Promise<Response> {
  try {
    await database().query("select 1");
    return Response.json({ works: true });
  } catch {
    return Response.json({ works: false }, { status: 503 });
  }
}
