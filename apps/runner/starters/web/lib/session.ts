import { cookies } from "next/headers";
import { beginSession, endSession, type Person, personOf } from "./people.ts";

const name = "session";

/** Who is logged in. Ask this on the server before you show or change anything. */
export async function currentPerson(): Promise<Person | undefined> {
  const token = (await cookies()).get(name)?.value;
  return token ? personOf(token) : undefined;
}

export async function remember(person: Person): Promise<void> {
  const { token, ends } = await beginSession(person);
  (await cookies()).set(name, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: ends,
  });
}

export async function forget(): Promise<void> {
  const all = await cookies();
  const token = all.get(name)?.value;
  if (token) await endSession(token);
  all.delete(name);
}
