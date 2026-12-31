import Link from "next/link";
import { shortest } from "../../lib/form.ts";
import { AccountForm } from "../account-form.tsx";

const problems: Record<string, string> = {
  email: "This is not an email address.",
  password: `The password needs at least ${shortest} characters.`,
  person: "No account could be made with this email address.",
};

export default async function SignUp({ searchParams }: PageProps<"/signup">) {
  const { wrong } = await searchParams;
  return (
    <>
      <h1>Sign up</h1>
      <AccountForm
        what="sign-up"
        button="Sign up"
        problem={problems[String(wrong)]}
      />
      <p>
        You have an account? <Link href="/login">Log in</Link>
      </p>
    </>
  );
}
