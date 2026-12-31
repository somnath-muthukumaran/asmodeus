import { createHash, randomBytes } from "node:crypto";
import { database } from "./database.ts";
import type { Entered } from "./form.ts";
import { hashPassword, isPassword } from "./password.ts";

export type Person = { id: string; email: string };

/** A session ends after this many days. */
const days = 30;

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Makes an account. Gives nothing when the email address is taken. */
export async function signUp(entered: Entered): Promise<Person | undefined> {
  const { rows } = await database().query<Person>(
    `insert into people (email, password) values ($1, $2)
     on conflict (email) do nothing returning id, email`,
    [entered.email, await hashPassword(entered.password)],
  );
  return rows[0];
}

export async function logIn(entered: Entered): Promise<Person | undefined> {
  const { rows } = await database().query<Person & { password: string }>(
    "select id, email, password from people where email = $1",
    [entered.email],
  );
  const [found] = rows;
  if (!found) {
    // Takes as long as a wrong password, so that nobody learns who is here.
    await hashPassword(entered.password);
    return undefined;
  }
  return (await isPassword(entered.password, found.password))
    ? { id: found.id, email: found.email }
    : undefined;
}

/** Begins a session. Only a hash of its token is kept. */
export async function beginSession(person: Person) {
  const token = randomBytes(32).toString("base64url");
  const ends = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await database().query("delete from sessions where ends_at < now()");
  await database().query(
    "insert into sessions (token_hash, person_id, ends_at) values ($1, $2, $3)",
    [hashToken(token), person.id, ends],
  );
  return { token, ends };
}

export async function personOf(token: string): Promise<Person | undefined> {
  const { rows } = await database().query<Person>(
    `select people.id, people.email from sessions
     join people on people.id = sessions.person_id
     where sessions.token_hash = $1 and sessions.ends_at > now()`,
    [hashToken(token)],
  );
  return rows[0];
}

export async function endSession(token: string): Promise<void> {
  await database().query("delete from sessions where token_hash = $1", [
    hashToken(token),
  ]);
}
