import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonClient, cleanUp, createAdmin, serviceClient, signUpConfirmed } from "../helpers/supabase";
import { ownerDelete, ownerInsert, ownerSql, sqlText } from "../helpers/database";

const RUN = `M31-${Date.now()}`;
const service = serviceClient();
const users: string[] = [];

beforeAll(async () => {
  users.push((await createAdmin()).userId);
});

afterAll(async () => {
  await cleanUp(users);
});

describe("do not contact", () => {
  const phone = `703${String(Date.now()).slice(-7)}`;
  const check = async (value: string) => (await service.rpc("is_suppressed", { p_kind: "phone", p_value: value })).data;

  beforeAll(() => {
    const business = `Suppressed ${RUN}`;
    ownerInsert("businesses", { name: business });
    ownerSql(
      `insert into public.business_contacts (business_id, kind, value, flag, flag_reason)
       select id, 'phone', ${sqlText(phone)}, 'do_not_contact', 'Asked us to stop' from public.businesses where name = ${sqlText(business)}`,
    );
  });

  it("is remembered however the number is written, after the record is gone", async () => {
    const written = `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)} ext. 4`;
    expect(await check(written)).toBe(true);
    ownerDelete("business_contacts", { value: phone });
    expect(await check(`+1 ${phone}`)).toBe(true);
    expect(await check("7035550000")).toBe(false);
  });

  it("holds no readable number, and only an admin may ask", async () => {
    const stored = await service.from("contact_suppressions").select("*");
    expect(JSON.stringify(stored.data)).not.toContain(phone);
    const customer = await signUpConfirmed({ full_name: "Sam Test", company_name: `Suppressed Co ${RUN}` });
    users.push(customer.userId);
    for (const client of [anonClient(), customer.client]) {
      expect((await client.rpc("is_suppressed", { p_kind: "phone", p_value: phone })).error).not.toBeNull();
    }
    expect((await customer.client.from("contact_suppressions").select("id")).data).toEqual([]);
  });
});
