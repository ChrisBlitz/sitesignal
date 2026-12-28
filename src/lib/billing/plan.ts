/** Money is always whole cents. */
export const FIRST_PERIOD_PRICE_CENTS = 9_900;
export const STANDARD_PRICE_CENTS = 15_000;

export const GUARANTEED_LEADS = 6;
export const TARGET_LEADS = 10;
export const REPORTS_PER_PERIOD = 2;
export const DISPUTE_WINDOW_DAYS = 14;
/** Proposed default; to be confirmed before Stripe work. */
export const DEFAULT_GRACE_DAYS = 7;

/** `periodIndex` 0 is the first month of a subscription. */
export function planPriceCents(periodIndex: number): number {
  if (!Number.isInteger(periodIndex) || periodIndex < 0) {
    throw new RangeError(`Invalid billing period: ${periodIndex}`);
  }
  return periodIndex === 0 ? FIRST_PERIOD_PRICE_CENTS : STANDARD_PRICE_CENTS;
}
