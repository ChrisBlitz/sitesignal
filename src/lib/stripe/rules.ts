/** Stripe settings, or null when billing isn't set up. Test mode only until refunds exist (M18). */
export interface StripeSettings {
  secretKey: string;
  webhookSecret: string;
  priceId: string;
  /** The once-only discount that makes the first month $99. */
  couponId: string;
  /** The portal settings: cancel at period end only, no plan switching. */
  portalId: string;
  /** Shows the database that a billing write came from this server. */
  billingSecret: string;
  apiBase: URL;
}

const DEFAULT_BASE = "https://api.stripe.com";

export function stripeSettings(env: Record<string, string | undefined>): StripeSettings | null {
  const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? "";
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  const priceId = env.STRIPE_PRICE_ID?.trim() ?? "";
  const couponId = env.STRIPE_COUPON_ID?.trim() ?? "";
  const portalId = env.STRIPE_PORTAL_ID?.trim() ?? "";
  const billingSecret = env.BILLING_SECRET?.trim() ?? "";
  if (!secretKey || !webhookSecret || !priceId || !couponId || !portalId || billingSecret.length < 32) {
    return null;
  }
  // No real charges until guarantee refunds can be paid.
  if (!/^(sk|rk)_test_/.test(secretKey)) return null;
  const apiBase = new URL(env.STRIPE_API_BASE?.trim() || DEFAULT_BASE);
  const local = ["127.0.0.1", "localhost"].includes(apiBase.hostname);
  if (!local && apiBase.origin !== DEFAULT_BASE) return null;
  return { secretKey, webhookSecret, priceId, couponId, portalId, billingSecret, apiBase };
}
