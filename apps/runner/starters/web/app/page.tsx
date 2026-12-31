import Link from "next/link";
import { product } from "../lib/product.ts";
import { currentPerson } from "../lib/session.ts";

export default async function Home() {
  const person = await currentPerson();
  return (
    <>
      <h1>{product}</h1>
      {person ? (
        <>
          <p>You are logged in as {person.email}.</p>
          <form action="/session" method="post">
            <button type="submit" name="do" value="log-out">
              Log out
            </button>
          </form>
        </>
      ) : (
        <p>
          <Link href="/signup">Sign up</Link> or{" "}
          <Link href="/login">log in</Link>
        </p>
      )}
    </>
  );
}
