import { afterAll, describe, expect, it } from "vitest";
import { mailedLink, type LinkType } from "../helpers/mail";
import { anonClient, cleanUp, serviceClient, uniqueEmail } from "../helpers/supabase";

/*
 * Someone who does not own an address must never end up able to use it.
 * Every case here goes through the public API, as an attacker with the
 * publishable key would, and confirms with the link that was really emailed.
 */
const STRANGER = "stranger-password-123";
const OWNER = "owner-password-12345";
const service = serviceClient();
const created: string[] = [];

afterAll(() => cleanUp(created));

// The mail server allows one message a second to an address.
const mailPause = () => new Promise((resolve) => setTimeout(resolve, 1_100));

async function strangerSignsUp(email: string) {
  const { data, error } = await anonClient().auth.signUp({
    email,
    password: STRANGER,
    options: { data: { full_name: "A Stranger", company_name: "Stranger Cleaning" } },
  });
  expect(error).toBeNull();
  expect(data.session).toBeNull();
  created.push(data.user!.id);
  return data.user!.id;
}

/** What the owner of the inbox does: press the button on the emailed link. */
async function openLink(email: string, type: LinkType) {
  const url = await mailedLink(email, type);
  const client = anonClient();
  const { data, error } = await client.auth.verifyOtp({
    token_hash: url.searchParams.get("token_hash")!,
    type,
  });
  expect(error).toBeNull();
  return { client, token: data.session!.access_token, refresh: data.session!.refresh_token };
}

async function signIn(email: string, password: string) {
  return anonClient().auth.signInWithPassword({ email, password });
}

async function expectStrangerShutOut(email: string, userId: string) {
  const attempt = await signIn(email, STRANGER);
  expect(attempt.data.session).toBeNull();
  expect(attempt.error?.code).toBe("invalid_credentials");

  const memberships = await service.from("company_memberships").select("user_id").eq("user_id", userId);
  expect(memberships.data).toEqual([]);
  const profile = await service.from("users").select("name").eq("id", userId);
  expect(profile.data).toEqual([{ name: "" }]);
}

describe("registering with someone else's address", () => {
  it("gains nothing when the owner clicks the confirmation email", async () => {
    const email = uniqueEmail("victim");
    const userId = await strangerSignsUp(email);
    await openLink(email, "email");
    await expectStrangerShutOut(email, userId);
  });

  it("gains nothing when the owner then registers too", async () => {
    const email = uniqueEmail("victim-second");
    const userId = await strangerSignsUp(email);
    await mailPause();
    const again = await anonClient().auth.signUp({ email, password: OWNER });
    expect(again.error).toBeNull();
    await openLink(email, "email");
    await expectStrangerShutOut(email, userId);
  });

  it("gains nothing when the owner confirms through a password reset", async () => {
    const email = uniqueEmail("victim-reset");
    const userId = await strangerSignsUp(email);
    await mailPause();
    const reset = await anonClient().auth.resetPasswordForEmail(email);
    expect(reset.error).toBeNull();
    await openLink(email, "recovery");
    await expectStrangerShutOut(email, userId);
  });

  it("gains nothing when the owner confirms through an emailed sign-in link", async () => {
    const email = uniqueEmail("victim-magic");
    const userId = await strangerSignsUp(email);
    await mailPause();
    const otp = await anonClient().auth.signInWithOtp({ email });
    expect(otp.error).toBeNull();
    await openLink(email, "email");
    await expectStrangerShutOut(email, userId);
  });

  it("cannot move an account of their own onto the address", async () => {
    const own = uniqueEmail("mover");
    const userId = await strangerSignsUp(own);
    const { client } = await openLink(own, "email");

    const target = uniqueEmail("target");
    const change = await client.auth.updateUser({ email: target });
    expect(change.error).not.toBeNull();

    const { data } = await service.auth.admin.getUserById(userId);
    expect(data.user?.email).toBe(own);
    expect(data.user?.new_email ?? "").toBe("");
  });

  it("cannot sign in anonymously and attach the address later", async () => {
    const { data, error } = await anonClient().auth.signInAnonymously();
    expect(data.session).toBeNull();
    expect(error).not.toBeNull();
  });
});

describe("the genuine owner", () => {
  it("confirms, chooses a password and creates one company", async () => {
    const email = uniqueEmail("owner");
    const signUp = await anonClient().auth.signUp({ email, password: "thrown-away-value-123" });
    created.push(signUp.data.user!.id);
    const { client } = await openLink(email, "email");

    expect((await client.auth.updateUser({ password: OWNER })).error).toBeNull();
    const first = await client.rpc("create_my_company", {
      p_full_name: " Robin Owner ",
      p_company_name: "Owner Cleaning",
    });
    expect(first.error).toBeNull();
    const second = await client.rpc("create_my_company", {
      p_full_name: "Robin Owner",
      p_company_name: "Another Cleaning",
    });
    expect(second.error).not.toBeNull();

    expect((await signIn(email, OWNER)).error).toBeNull();
    const profile = await client.from("users").select("name");
    expect(profile.data).toEqual([{ name: "Robin Owner" }]);
    const companies = await client.from("companies").select("name, onboarded_at");
    expect(companies.data).toEqual([{ name: "Owner Cleaning", onboarded_at: null }]);
  });

  it("cannot create a company with a blank name, and nobody signed out can create one", async () => {
    const email = uniqueEmail("blank");
    const userId = await strangerSignsUp(email);
    const { client } = await openLink(email, "email");
    const blank = await client.rpc("create_my_company", { p_full_name: "A", p_company_name: "  " });
    expect(blank.error).not.toBeNull();
    const anonymous = await anonClient().rpc("create_my_company", {
      p_full_name: "A",
      p_company_name: "B",
    });
    expect(anonymous.error).not.toBeNull();
    const memberships = await service.from("company_memberships").select("user_id").eq("user_id", userId);
    expect(memberships.data).toEqual([]);
  });
});

describe("ended sessions", () => {
  const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const headers = (token: string) => ({
    apikey: key(),
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  });

  /** Uses a raw token, the way a stolen one would be used. */
  async function companiesSeenWith(token: string) {
    const response = await fetch(`${url()}/rest/v1/companies?select=name`, { headers: headers(token) });
    expect(response.status).toBe(200);
    return (await response.json()) as { name: string }[];
  }
  async function authAccepts(token: string) {
    return (await fetch(`${url()}/auth/v1/user`, { headers: headers(token) })).ok;
  }
  async function refreshWorks(refresh: string) {
    const { data } = await anonClient().auth.refreshSession({ refresh_token: refresh });
    return data.session !== null;
  }

  async function twoSessions(label: string) {
    const email = uniqueEmail(label);
    const signUp = await anonClient().auth.signUp({ email, password: "thrown-away-value-123" });
    created.push(signUp.data.user!.id);
    const current = await openLink(email, "email");
    await current.client.auth.updateUser({ password: OWNER });
    const made = await current.client.rpc("create_my_company", {
      p_full_name: "Sam Sessions",
      p_company_name: `${label} Cleaning`,
    });
    expect(made.error).toBeNull();

    const other = (await signIn(email, OWNER)).data.session!;
    expect(await companiesSeenWith(other.access_token)).toHaveLength(1);
    expect(await authAccepts(other.access_token)).toBe(true);
    return { email, current, other };
  }

  async function expectDead(session: { access_token: string; refresh_token: string }) {
    // The token itself has not expired; it is refused because its session is gone.
    expect(await companiesSeenWith(session.access_token)).toEqual([]);
    expect(await authAccepts(session.access_token)).toBe(false);
    expect(await refreshWorks(session.refresh_token)).toBe(false);
  }

  it("changing the password ends every other session, without the app asking", async () => {
    const { current, other } = await twoSessions("changed");
    expect((await current.client.auth.updateUser({ password: "a-newer-password-123" })).error).toBeNull();

    await expectDead(other);
    expect(await companiesSeenWith(current.token)).toHaveLength(1);
  });

  it("resetting a forgotten password ends every earlier session", async () => {
    const { email, current, other } = await twoSessions("reset");
    await mailPause();
    await anonClient().auth.resetPasswordForEmail(email);
    const recovered = await openLink(email, "recovery");
    expect((await recovered.client.auth.updateUser({ password: "a-newer-password-123" })).error).toBeNull();

    await expectDead(other);
    await expectDead({ access_token: current.token, refresh_token: current.refresh });
    expect(await companiesSeenWith(recovered.token)).toHaveLength(1);
  });

  it("signing out ends that session's access at once, including writes", async () => {
    const { current, other } = await twoSessions("signout");
    expect((await current.client.auth.signOut({ scope: "others" })).error).toBeNull();
    await expectDead(other);

    // A column a signed-in user may still write directly; companies have none.
    const write = await fetch(`${url()}/rest/v1/users?name=neq.x`, {
      method: "PATCH",
      headers: { ...headers(other.access_token), Prefer: "return=representation" },
      body: JSON.stringify({ name: "Hijacked" }),
    });
    expect(await write.json()).toEqual([]);
  });
});
