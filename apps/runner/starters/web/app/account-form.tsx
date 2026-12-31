import { shortest } from "../lib/form.ts";

type Props = {
  what: "sign-up" | "log-in";
  button: string;
  /** What was wrong with the last try, in words. */
  problem?: string;
};

export function AccountForm({ what, button, problem }: Props) {
  return (
    <form action="/session" method="post">
      {problem && <p role="alert">{problem}</p>}
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete={
            what === "sign-up" ? "new-password" : "current-password"
          }
          minLength={shortest}
          required
        />
      </label>
      <button type="submit" name="do" value={what}>
        {button}
      </button>
    </form>
  );
}
