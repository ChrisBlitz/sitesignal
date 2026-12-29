"use server";

import { redirect } from "next/navigation";
import { parsePublicEnv } from "@/lib/env";
import { requireCustomer } from "@/lib/permissions";
import { openPortal, startCheckout, type Destination } from "@/lib/stripe/checkout";
import { stripeSettings, type StripeSettings } from "@/lib/stripe/rules";

const NOT_SET_UP = { error: "Billing isn't set up on this server." };

async function goTo(open: (settings: StripeSettings, appUrl: string) => Promise<Destination>) {
  const settings = stripeSettings(process.env);
  if (!settings) return NOT_SET_UP;
  let destination: Destination;
  try {
    destination = await open(settings, parsePublicEnv(process.env).NEXT_PUBLIC_APP_URL);
  } catch (error) {
    console.error("Billing request failed", error);
    return { error: "We couldn't reach the payment service. Try again in a minute." };
  }
  if ("error" in destination) return destination;
  redirect(destination.url);
}

export async function subscribe(): Promise<{ error: string }> {
  const viewer = await requireCustomer();
  return goTo((settings, appUrl) =>
    startCheckout(
      {
        companyId: viewer.company.id,
        companyName: viewer.company.name,
        email: viewer.email,
        blocked: viewer.company.blocked,
      },
      settings,
      appUrl,
    ),
  );
}

export async function manageBilling(): Promise<{ error: string }> {
  const viewer = await requireCustomer();
  return goTo((settings, appUrl) => openPortal(viewer.company.id, settings, appUrl));
}
