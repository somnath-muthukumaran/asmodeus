export const shortest = 12;
const longest = 200;

export type Entered = { email: string; password: string };

/** What a person typed to sign up or log in, or what is wrong with it. */
export function readForm(form: FormData): Entered | { wrong: string } {
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(form.get("password") ?? "");
  if (email.length > longest || !/^[^\s@]+@[^\s@]+$/.test(email))
    return { wrong: "email" };
  if (password.length < shortest || password.length > longest)
    return { wrong: "password" };
  return { email, password };
}

/** Whether a form was sent by a page of this app and not by another one. */
export function isOwn(request: Request): boolean {
  const from = request.headers.get("origin");
  if (!from || !URL.canParse(from)) return false;
  return new URL(from).host === request.headers.get("host");
}
