import type { CostSum, Currency, ShownMoney } from "@asmodeus/contracts";

// The providers bill in dollars, and so does everything that is kept and typed.
// Only what is shown is turned into the currency of the organisation. It is the
// same for the whole app, so it stands here and not in every page.
let shown: ShownMoney | undefined;

/** Shows amounts in this currency from now on. Nothing means dollars. */
export const showMoneyIn = (money: ShownMoney | undefined) => {
  shown = money;
};

export const currencySigns: Record<Currency, string> = {
  USD: "$",
  INR: "₹",
  EUR: "€",
};

const sign = () => currencySigns[shown?.currency ?? "USD"];
const turned = (usd: number) => usd * (shown?.perDollar ?? 1);
const cents = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

/** Whole amounts stay short. Little is never shown as nothing. */
/** Cents say more than an estimate knows. */
export const range = (low: number, high: number) => {
  const [from, to] = [Math.floor(turned(low)), Math.ceil(turned(high))];
  const end = `${sign()}${to}`;
  return from < 1 || from === to
    ? `up to ${end}`
    : `${sign()}${from} to ${end}`;
};

const little = (usd: number) => usd > 0 && turned(usd) < 0.01;

export const dollars = (usd: number) => {
  if (little(usd)) return `under ${sign()}0.01`;
  const value = turned(usd);
  return `${sign()}${Number.isInteger(value) ? value : value.toFixed(2)}`;
};

/** Always with cents, for amounts that are added up. */
export const toCents = (usd: number) =>
  little(usd)
    ? `under ${sign()}0.01`
    : `${sign()}${turned(usd).toLocaleString("en-US", cents)}`;

/** A limit, without cents where there are none. */
export const limit = (usd: number) => {
  const value = turned(usd);
  return Number.isInteger(value)
    ? `${sign()}${value.toLocaleString("en-US")}`
    : toCents(usd);
};

/** What was spent, in words. Nothing when the person may not see it. */
export function amount({
  usd,
  notKnown = 0,
}: Partial<CostSum>): string | undefined {
  if (usd === undefined) return undefined;
  if (!notKnown) return toCents(usd);
  return usd > 0
    ? `${toCents(usd)}, price not known for part`
    : "price not known";
}
