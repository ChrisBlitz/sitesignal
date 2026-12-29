/*
 * A stand-in for the parts of Stripe the app uses. It keeps state the way Stripe
 * would, serves a checkout page and a portal page, and signs notifications.
 */
import { createHmac, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const FAKE_STRIPE_PORT = 3198;
export const FAKE_STRIPE_URL = `http://127.0.0.1:${FAKE_STRIPE_PORT}`;
export const STRIPE_WEBHOOK_SECRET = "whsec_used_only_by_tests";
export const BILLING_SECRET = "a billing secret used only by tests";
export const PRICE_ID = "price_test";
export const COUPON_ID = "coupon_test";
export const PORTAL_ID = "bpc_test";

export const stripeSettingsFor = (url: string) => ({
  secretKey: "sk_test_stand_in",
  webhookSecret: STRIPE_WEBHOOK_SECRET,
  priceId: PRICE_ID,
  couponId: COUPON_ID,
  portalId: PORTAL_ID,
  billingSecret: BILLING_SECRET,
  apiBase: new URL(url),
});

export function signedEvent(payload: string, secret = STRIPE_WEBHOOK_SECRET, at = Date.now()) {
  const timestamp = Math.floor(at / 1000);
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return { "stripe-signature": `t=${timestamp},v1=${signature}` };
}

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const monthAfter = (date: Date) => {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
};
const id = (kind: string) => `${kind}_${randomUUID().replaceAll("-", "").slice(0, 20)}`;

/* eslint-disable @typescript-eslint/no-explicit-any -- loosely shaped like Stripe's own JSON */
type Record_ = Record<string, any>;

export async function fakeStripe(port = 0) {
  const customers = new Map<string, Record_>();
  const subscriptions = new Map<string, Record_>();
  const invoices = new Map<string, Record_>();
  const intents = new Map<string, Record_>();
  const charges = new Map<string, Record_>();
  const sessions = new Map<string, Record_>();
  const refunds = new Map<string, Record_>();
  const disputes: Record_[] = [];
  /** How the next refunds behave. "lose": made, but the answer never arrives. */
  let refundMode: "succeeded" | "pending" | "refuse" | "lose" = "succeeded";
  const replies = new Map<string, unknown>();
  const requests: { method: string; path: string; body: Record<string, string> }[] = [];
  let url = "";

  const list = (data: unknown[]) => ({ object: "list", data, has_more: false, url: "" });
  const of = (map: Map<string, Record_>, customer: string | null) =>
    [...map.values()].filter((row) => !customer || row.customer === customer).reverse();

  function bill(subscription: Record_, start: Date, discounted: boolean, paid: boolean) {
    const end = monthAfter(start);
    const due = discounted ? 9_900 : 15_000;
    const invoice: Record_ = {
      id: id("in"),
      object: "invoice",
      customer: subscription.customer,
      status: paid ? "paid" : "open",
      amount_paid: paid ? due : 0,
      total: due,
      total_discount_amounts: discounted ? [{ amount: 5_100, discount: "di_test" }] : [],
      status_transitions: { paid_at: paid ? seconds(start) : null },
      parent: {
        type: "subscription_details",
        subscription_details: { subscription: subscription.id },
      },
      lines: list([
        {
          period: { start: seconds(start), end: seconds(end) },
          parent: { type: "subscription_item_details", subscription_item_details: {} },
        },
      ]),
    };
    invoices.set(invoice.id, invoice);
    subscription.items.data[0].current_period_start = seconds(start);
    subscription.items.data[0].current_period_end = seconds(end);
    if (paid) collect(invoice);
    return invoice;
  }

  function collect(invoice: Record_) {
    const charge = { id: id("ch"), customer: invoice.customer, amount_refunded: 0, disputed: false };
    charges.set(charge.id, charge);
    const intent = { id: id("pi"), customer: invoice.customer, latest_charge: charge.id };
    intents.set(intent.id, intent);
    invoice.payment_intent_for_test = intent.id;
    invoice.charge_for_test = charge.id;
    invoice.status = "paid";
    invoice.amount_paid = invoice.total;
    invoice.status_transitions.paid_at ??= seconds(new Date());
  }

  /** The customer paid on the checkout page. */
  function complete(sessionId: string, at = new Date()) {
    const session = sessions.get(sessionId)!;
    session.status = "complete";
    session.url = null;
    const subscription: Record_ = {
      id: id("sub"),
      object: "subscription",
      customer: session.customer,
      status: "active",
      billing_cycle_anchor: seconds(at),
      cancel_at: null,
      cancel_at_period_end: false,
      default_payment_method: {
        id: "pm_test",
        card: { brand: "visa", last4: "4242", exp_month: 8, exp_year: 2030 },
      },
      items: list([{ id: id("si") }]),
    };
    subscriptions.set(subscription.id, subscription);
    bill(subscription, at, session.discounted, true);
    return subscription;
  }

  function addRefund(intent: string, amount: number, metadata: Record_, status: string) {
    const refund = {
      id: id("re"),
      object: "refund",
      payment_intent: intent,
      amount,
      metadata,
      status,
      failure_reason: null as string | null,
    };
    refunds.set(refund.id, refund);
    return refund;
  }

  function parse(text: string) {
    return Object.fromEntries(new URLSearchParams(text));
  }

  function answer(method: string, path: string, query: URLSearchParams, body: Record<string, string>) {
    const [, resource, first, second] = path.slice("/v1".length).split("/");
    const name = resource === "checkout" || resource === "billing_portal" ? `${resource}/${first}` : resource;
    const key = resource === "checkout" || resource === "billing_portal" ? second : first;
    const action = resource === "invoices" ? second : undefined;
    const customer = query.get("customer");
    if (name === "customers") {
      if (method === "GET") return customers.get(key!);
      const row = { id: id("cus"), object: "customer", metadata: { company_id: body["metadata[company_id]"] } };
      customers.set(row.id, row);
      return row;
    }
    if (name === "subscriptions") {
      if (!key) return list(of(subscriptions, customer));
      const row = subscriptions.get(key);
      if (!row) return undefined;
      if (method === "DELETE") row.status = "canceled";
      if (method === "POST" && body.cancel_at_period_end === "true") {
        row.cancel_at_period_end = true;
        row.cancel_at = row.items.data[0].current_period_end;
      }
      return row;
    }
    if (name === "invoices") {
      if (!key) return list(of(invoices, customer));
      const row = invoices.get(key)!;
      if (action === "void") row.status = "void";
      return row;
    }
    if (name === "invoice_payments") {
      const invoice = invoices.get(query.get("invoice")!);
      const intent = invoice?.payment_intent_for_test;
      return list(intent ? [{ payment: { type: "payment_intent", payment_intent: intent } }] : []);
    }
    if (name === "payment_intents") {
      const intent = intents.get(key!)!;
      return { ...intent, latest_charge: charges.get(intent.latest_charge) };
    }
    if (name === "charges") return charges.get(key!);
    if (name === "disputes") {
      return list(disputes.filter((d) => d.payment_intent === query.get("payment_intent")));
    }
    if (name === "refunds") {
      if (method === "GET") {
        const intent = query.get("payment_intent");
        return list([...refunds.values()].filter((r) => r.payment_intent === intent).reverse());
      }
      if (refundMode === "refuse") return undefined;
      const metadata = Object.fromEntries(
        Object.entries(body)
          .filter(([field]) => field.startsWith("metadata["))
          .map(([field, value]) => [field.slice(9, -1), value]),
      );
      const status = refundMode === "pending" ? "pending" : "succeeded";
      return addRefund(body.payment_intent, Number(body.amount), metadata, status);
    }
    if (name === "checkout/sessions") {
      if (method === "GET") return list(of(sessions, customer));
      const session: Record_ = {
        id: id("cs"),
        object: "checkout.session",
        customer: body.customer,
        status: "open",
        discounted: body["discounts[0][coupon]"] === COUPON_ID,
        success_url: body.success_url,
      };
      session.url = `${url}/pay/${session.id}`;
      sessions.set(session.id, session);
      return session;
    }
    if (name === "billing_portal/sessions") {
      if (body.configuration !== PORTAL_ID) return undefined;
      return { url: `${url}/portal/${body.customer}?back=${encodeURIComponent(body.return_url)}` };
    }
    return undefined;
  }

  const page = (response: ServerResponse, html: string) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><title>Stripe stand-in</title>${html}`);
  };
  const to = (response: ServerResponse, location: string) => {
    response.writeHead(303, { location });
    response.end();
  };

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const address = new URL(request.url!, url);
    const method = request.method!;
    let text = "";
    for await (const chunk of request) text += chunk;
    const path = address.pathname;

    // The two pages a browser is sent to.
    if (path.startsWith("/pay/")) {
      const session = sessions.get(path.slice(5))!;
      if (method === "GET") {
        return page(response, `<h1>Checkout</h1><form method="post"><button>Pay</button></form>`);
      }
      const back = session.success_url;
      complete(session.id);
      return to(response, back);
    }
    if (path.startsWith("/portal/")) {
      const back = address.searchParams.get("back")!;
      if (method === "GET") {
        return page(response, `<h1>Portal</h1><form method="post"><button>Cancel plan</button></form>`);
      }
      for (const row of of(subscriptions, path.slice(8))) {
        row.cancel_at_period_end = true;
        row.cancel_at = row.items.data[0].current_period_end;
      }
      return to(response, back);
    }

    const body = parse(text);
    requests.push({ method, path, body });
    const idempotency = method === "POST" ? (request.headers["idempotency-key"] as string) : "";
    const result =
      (idempotency && replies.get(idempotency)) || answer(method, path, address.searchParams, body);
    if (idempotency && result) replies.set(idempotency, result);
    if (refundMode === "lose" && method === "POST" && path === "/v1/refunds") {
      return void response.socket?.destroy();
    }
    response.writeHead(result ? 200 : 404, { "content-type": "application/json" });
    response.end(
      JSON.stringify(result ?? { error: { type: "invalid_request_error", message: "No such object" } }),
    );
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      console.error(error);
      response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    requests,
    sessions,
    subscriptions,
    invoices,
    complete,
    /** The next month's invoice, paid or not. */
    renew(subscriptionId: string, start: Date, paid: boolean) {
      const subscription = subscriptions.get(subscriptionId)!;
      const invoice = bill(subscription, start, false, paid);
      subscription.status = paid ? "active" : "past_due";
      return invoice;
    },
    pay(invoiceId: string) {
      const invoice = invoices.get(invoiceId)!;
      collect(invoice);
      subscriptions.get(invoice.parent.subscription_details.subscription)!.status = "active";
    },
    /** A refund made by hand in Stripe's dashboard. */
    refund(invoiceId: string, cents: number) {
      addRefund(invoices.get(invoiceId)!.payment_intent_for_test, cents, {}, "succeeded");
    },
    refunds,
    setRefundMode(mode: typeof refundMode) {
      refundMode = mode;
    },
    /** As after 24 hours, when Stripe no longer remembers a key. */
    forgetKeys: () => replies.clear(),
    dispute(invoiceId: string, status = "needs_response") {
      const invoice = invoices.get(invoiceId)!;
      charges.get(invoice.charge_for_test)!.disputed = true;
      disputes.push({ id: id("dp"), payment_intent: invoice.payment_intent_for_test, status });
    },
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
