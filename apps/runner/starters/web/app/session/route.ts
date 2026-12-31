import { isOwn, readForm } from "../../lib/form.ts";
import { logIn, signUp } from "../../lib/people.ts";
import { forget, remember } from "../../lib/session.ts";

const go = (to: string) =>
  new Response(null, { status: 303, headers: { Location: to } });

/** Takes the forms to sign up, to log in and to log out. */
export async function POST(request: Request): Promise<Response> {
  if (!isOwn(request)) return new Response("Not allowed", { status: 403 });
  const form = await request.formData();
  const what = form.get("do");
  if (what === "log-out") {
    await forget();
    return go("/");
  }
  const page = what === "sign-up" ? "/signup" : "/login";
  const entered = readForm(form);
  if ("wrong" in entered) return go(`${page}?wrong=${entered.wrong}`);
  const person =
    what === "sign-up" ? await signUp(entered) : await logIn(entered);
  if (!person) return go(`${page}?wrong=person`);
  await remember(person);
  return go("/");
}
