import Link from "next/link";
import { AccountForm } from "../account-form.tsx";

export default async function LogIn({ searchParams }: PageProps<"/login">) {
  const { wrong } = await searchParams;
  return (
    <>
      <h1>Log in</h1>
      <AccountForm
        what="log-in"
        button="Log in"
        problem={
          wrong ? "The email address or the password is wrong." : undefined
        }
      />
      <p>
        You are new here? <Link href="/signup">Sign up</Link>
      </p>
    </>
  );
}
