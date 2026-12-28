import { expect, type Page } from "@playwright/test";
import { createConfirmedUser, loudounAuthority, PASSWORD, serviceClient, uniqueEmail } from "./supabase";

export async function makeAdmin(label: string) {
  const email = uniqueEmail(label);
  const id = await createConfirmedUser(email);
  const { error } = await serviceClient().from("platform_admins").insert({ user_id: id });
  if (error) throw error;
  return { id, email };
}

export async function signIn(page: Page, email: string, landing = "/admin") {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(landing);
}

/** A fictional permit, written past the app. Returns its id. */
export async function addPermit(number: string, address: string, city: string, issued = "2026-02-24") {
  const authority = await loudounAuthority();
  const { data, error } = await serviceClient()
    .from("permits")
    .insert({
      permit_number: number,
      issuing_authority_id: authority.id,
      address,
      city,
      county_id: authority.county_id,
      project_type: "tenant_improvement",
      issue_date: issued,
      description: "Automated test record.",
      source_url: "https://records.example.com/1",
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
