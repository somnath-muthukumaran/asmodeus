// Messages that a payment service sends after something happened there. It
// cannot reach an app on this computer, so recorded ones are played to it.
import { createHmac, randomBytes } from "node:crypto";
import type { PaymentMessages } from "@asmodeus/contracts";

const intent = (more: object) => ({
  id: "pi_3SampleSampleSample01",
  object: "payment_intent",
  amount: 2000,
  currency: "eur",
  livemode: false,
  metadata: {},
  payment_method_types: ["card"],
  ...more,
});

/** As the service sends them, with made-up ids. Shortened to what apps read. */
const recorded = [
  {
    key: "paid",
    name: "A payment went through",
    type: "payment_intent.succeeded",
    object: intent({
      status: "succeeded",
      amount_received: 2000,
      latest_charge: "ch_3SampleSampleSample01",
    }),
  },
  {
    key: "failed",
    name: "A payment failed",
    type: "payment_intent.payment_failed",
    object: intent({
      status: "requires_payment_method",
      amount_received: 0,
      last_payment_error: {
        code: "card_declined",
        decline_code: "generic_decline",
        message: "Your card was declined.",
        type: "card_error",
      },
    }),
  },
  {
    key: "checkout",
    name: "A checkout was finished",
    type: "checkout.session.completed",
    object: {
      id: "cs_test_SampleSampleSample01",
      object: "checkout.session",
      amount_subtotal: 2000,
      amount_total: 2000,
      currency: "eur",
      customer_details: { email: "ada@example.com", name: "Ada" },
      livemode: false,
      metadata: {},
      mode: "payment",
      payment_intent: "pi_3SampleSampleSample01",
      payment_status: "paid",
      status: "complete",
    },
  },
  {
    key: "refunded",
    name: "A payment was refunded",
    type: "charge.refunded",
    object: {
      id: "ch_3SampleSampleSample01",
      object: "charge",
      amount: 2000,
      amount_captured: 2000,
      amount_refunded: 2000,
      currency: "eur",
      livemode: false,
      metadata: {},
      paid: true,
      payment_intent: "pi_3SampleSampleSample01",
      refunded: true,
      status: "succeeded",
    },
  },
];
export const samples = recorded.map(({ key, name }) => ({ key, name }));

/** Whether one of its settings says that the app uses the service. */
export const usesPayments = (settings: string[]) =>
  settings.some((one) => /stripe/i.test(one));
/** The setting that holds what the messages are signed with. */
export const signs = (name: string) =>
  /webhook.*secret|secret.*webhook/i.test(name);
export const newSigningSecret = () =>
  `whsec_${randomBytes(24).toString("hex")}`;

/** Where the app takes the messages, when its files show it. */
export function pathOf(files: string[]): string {
  for (const file of files) {
    const route =
      /(?:^|\/)app\/(.+)\/route\.[jt]sx?$/.exec(file)?.[1] ??
      /(?:^|\/)pages\/(api\/.+)\.[jt]sx?$/.exec(file)?.[1];
    if (!route || !/webhook/i.test(route) || route.includes("[")) continue;
    // A folder in brackets only sorts the files.
    return `/${route.replace(/\([^)]*\)\//g, "")}`;
  }
  return "/webhooks/stripe";
}

/** Sends one to the app, signed as the service does it. */
export async function play(options: {
  address: string;
  path: string;
  sample: string;
  secret: string;
  signal: AbortSignal;
}): Promise<NonNullable<PaymentMessages["last"]>> {
  const { path, sample, secret } = options;
  const one = recorded.find(({ key }) => key === sample);
  if (!one) return { sample, reason: "This message is not known." };
  const now = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    id: `evt_${randomBytes(12).toString("hex")}`,
    object: "event",
    api_version: "2026-06-30",
    created: now,
    data: { object: { ...one.object, created: now } },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type: one.type,
  });
  const signature = createHmac("sha256", secret)
    .update(`${now}.${body}`)
    .digest("hex");
  try {
    const at = new URL(path, options.address);
    // Only to the app that is open, whatever the path says.
    if (at.origin !== new URL(options.address).origin)
      return { sample, reason: "This is not a path of the app." };
    const answer = await fetch(at, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json; charset=utf-8",
        "stripe-signature": `t=${now},v1=${signature}`,
      },
      body,
      signal: AbortSignal.any([options.signal, AbortSignal.timeout(20_000)]),
    });
    await answer.body?.cancel();
    return { sample, code: answer.status };
  } catch {
    return { sample, reason: "The app did not answer." };
  }
}
