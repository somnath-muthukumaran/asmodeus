import type { CostSum } from "@asmodeus/contracts";

/** Whole dollars stay short. Little is never shown as nothing. */
/** Cents say more than an estimate knows. */
export const range = (low: number, high: number) => {
  const to = `$${Math.ceil(high)}`;
  return low < 1 || Math.floor(low) === Math.ceil(high)
    ? `up to ${to}`
    : `$${Math.floor(low)} to ${to}`;
};

export const dollars = (usd: number) =>
  usd > 0 && usd < 0.01
    ? "under $0.01"
    : `$${Number.isInteger(usd) ? usd : usd.toFixed(2)}`;

/** Always with cents, for amounts that are added up. */
export const toCents = (usd: number) =>
  usd > 0 && usd < 0.01
    ? "under $0.01"
    : `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
