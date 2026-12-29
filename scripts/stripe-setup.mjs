// Creates the price, the first-month discount and the portal settings in Stripe
// test mode, and prints their ids for .env.local. Run once:
//   pnpm stripe:setup
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
if (!/^(sk|rk)_test_/.test(key)) {
  console.error("Set STRIPE_SECRET_KEY in .env.local to a test-mode key.");
  process.exit(1);
}
const stripe = new Stripe(key, { telemetry: false });

const price = await stripe.prices.create({
  currency: "usd",
  unit_amount: 15_000,
  recurring: { interval: "month" },
  product_data: { name: "SiteSignal monthly" },
});
const coupon = await stripe.coupons.create({
  name: "First month",
  amount_off: 5_100,
  currency: "usd",
  duration: "once",
});
const portal = await stripe.billingPortal.configurations.create({
  features: {
    payment_method_update: { enabled: true },
    invoice_history: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end", proration_behavior: "none" },
    subscription_update: { enabled: false },
  },
});

console.log(
  `STRIPE_PRICE_ID=${price.id}\nSTRIPE_COUPON_ID=${coupon.id}\nSTRIPE_PORTAL_ID=${portal.id}`,
);
console.log(
  "In the Stripe dashboard, under Billing, Revenue recovery, leave a subscription past due " +
    "when retries run out.",
);
