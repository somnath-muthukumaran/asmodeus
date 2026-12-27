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
