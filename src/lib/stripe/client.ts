import Stripe from "stripe";
import type { StripeSettings } from "./rules";

export function stripeClient({ secretKey, apiBase }: StripeSettings) {
  return new Stripe(secretKey, {
    protocol: apiBase.protocol === "http:" ? "http" : "https",
    host: apiBase.hostname,
    port: apiBase.port || (apiBase.protocol === "http:" ? "80" : "443"),
    maxNetworkRetries: 1,
    timeout: 15_000,
    telemetry: false,
  });
}
