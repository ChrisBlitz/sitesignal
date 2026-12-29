import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Json } from "../../src/types/database";
import { isBlank } from "../../src/lib/validation/text";
import { ownerInsert, ownerSql, ownerWrite, sqlText } from "../helpers/database";
import {
  cleanUp,
  completeDraft,
  createAdmin,
  loudounAuthority,
  qualifyPermit,
  retirePermits,
  serviceClient,
} from "../helpers/supabase";

// One test for each finding of the M9 audit.
const service = serviceClient();
const RUN = `FIX-${Date.now()}`;
const users: string[] = [];
let admin: Awaited<ReturnType<typeof createAdmin>>;
let authority: { id: string; county_id: string };
let next = 0;

beforeAll(async () => {
  authority = await loudounAuthority();
  admin = await createAdmin();
  users.push(admin.userId);
});

afterAll(async () => {
  await retirePermits(RUN);
  await cleanUp(users);
});

const permitRow = (address: string, extra: object = {}) => ({
  permit_number: `${RUN}-${next++}`,
  issuing_authority_id: authority.id,
  address,
  city: "Testville",
  county_id: authority.county_id,
  project_type: "tenant_improvement",
  issue_date: "2026-01-05",
  description: "Exam rooms and reception.",
  source_url: "https://records.test.example/1",
  ...extra,
});

/** A street of its own, so no two tests share a location. */
const street = () => `${next++} ${RUN} Ave`;
const named = () => `Clinic ${RUN} ${next++}`;

async function addPermit(address = street(), extra: object = {}) {
  const { data, error } = await service
    .from("permits")
    .insert(permitRow(address, extra))
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

const row = async (id: string) =>
  (await service.from("permits").select("*, display_status").eq("id", id).single()).data!;
const addressOf = async (id: string) => (await row(id)).address;

async function leadOf(permitId: string) {
  const { data, error } = await service
    .from("lead_permits")
    .select("lead:leads!lead_permits_lead_id_fkey(*)")
    .eq("permit_id", permitId)
    .maybeSingle();
  if (error) throw error;
  return data?.lead ?? null;
}

const versionOf = async (permitId: string) =>
  (await leadOf(permitId))?.updated_at ?? (await row(permitId)).updated_at;

async function save(permitId: string, values: Record<string, Json>) {
  return admin.client.rpc("save_research", {
    p_permit_id: permitId,
    p_version: ((await leadOf(permitId))?.updated_at ?? null) as never,
    p_values: values,
  });
}

async function ready(address?: string) {
  const id = await addPermit(address);
  await save(id, completeDraft(named()));
  return id;
}

async function correct(
  permitId: string,
  values: Record<string, string>,
  reason = "Wrong record",
  seen?: string,
) {
  return admin.client.rpc("correct_permit", {
    p_id: permitId,
    p_version: seen ?? (await row(permitId)).updated_at,
    p_reason: reason,
    p_values: values,
  });
}

const qualifyAt = (leadId: string, version: string) =>
  admin.client.rpc("qualify_lead", { p_lead_id: leadId, p_version: version });

const aside = (permitId: string, version: string, status: string, values: Record<string, string>) =>
  admin.client.rpc("set_research_aside", {
    p_permit_id: permitId,
    p_version: version,
    p_status: status,
    p_values: values,
  });

const reopen = async (permitId: string, reason = "Look again") =>
  admin.client.rpc("reopen_research", {
    p_permit_id: permitId,
    p_version: await versionOf(permitId),
    p_reason: reason,
  });

async function incorrect(permitId: string, reason = "Wrong business") {
  const lead = (await leadOf(permitId))!;
  return admin.client.rpc("mark_lead_incorrect", {
    p_lead_id: lead.id,
    p_version: lead.updated_at,
    p_reason: reason,
  });
}

async function attach(leadPermit: string, permitId: string, confirmed?: string, seen?: string) {
  const lead = (await leadOf(leadPermit))!;
  return admin.client.rpc("attach_permit", {
    p_lead_id: lead.id,
    p_version: seen ?? lead.updated_at,
    p_permit_id: permitId,
    p_confirmed_status: confirmed,
  });
}

const eventsOfLead = async (permitId: string) =>
  (
    await service
      .from("lead_events")
      .select("*")
      .eq("lead_id", (await leadOf(permitId))!.id)
      .order("id")
  ).data!;

/** A lead in each state that has left research, started from one permit. */
const DECIDED = {
  qualified: async (id: string) => {
    await qualifyPermit(admin.client, id, named());
  },
  incorrect: async (id: string) => {
    await qualifyPermit(admin.client, id, named());
    await incorrect(id);
  },
  early_watch: async (id: string) => {
    await save(id, completeDraft(named()));
    await aside(id, await versionOf(id), "early_watch", {
      waitingReason: "No tenant yet",
      recheckOn: "2099-01-01",
    });
  },
  not_relevant: async (id: string) => {
    await save(id, completeDraft(named()));
    await aside(id, await versionOf(id), "not_relevant", { reason: "Residential" });
  },
};
const STATES = Object.keys(DECIDED) as (keyof typeof DECIDED)[];

describe("C1: a correction makes an open page out of date", () => {
  it.each<[string, Record<string, string>]>([
    ["permit number", { permit_number: `${RUN}-renumbered` }],
    ["issue date", { issue_date: "2025-06-01" }],
    ["applicant", { applicant: "A different applicant" }],
    ["source link", { source_url: "https://records.test.example/2" }],
  ])("after the %s changes", async (_label, values) => {
    const id = await ready();
    const seen = (await leadOf(id))!;
    expect((await correct(id, values)).data).toBe("corrected");

    expect((await qualifyAt(seen.id, seen.updated_at)).data).toEqual({ status: "stale" });
    expect((await row(id)).research_status).toBe("in_research");
    const fresh = (await leadOf(id))!;
    expect((await qualifyAt(fresh.id, fresh.updated_at)).data).toEqual({ status: "qualified" });
  });

  it("also holds back marking a lead incorrect", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id, named());
    const seen = (await leadOf(id))!;
    await correct(id, { applicant: "Someone new" });
    const stale = await admin.client.rpc("mark_lead_incorrect", {
      p_lead_id: seen.id,
      p_version: seen.updated_at,
      p_reason: "x",
    });
    expect(stale.data).toBe("stale");
  });

  it("when a correction and a qualification arrive together", async () => {
    for (let i = 0; i < 8; i += 1) {
      const id = await ready();
      const seen = (await leadOf(id))!;
      // Both pages were opened before either acted.
      const permitSeen = (await row(id)).updated_at;
      const [qualified, corrected] = await Promise.all([
        qualifyAt(seen.id, seen.updated_at),
        correct(id, { issue_date: "2025-06-01" }, undefined, permitSeen),
      ]);
      const status = (qualified.data as { status: string }).status;
      // Either the decision came first and the correction was told to reload, or the reverse.
      expect([`${status}/${corrected.data}`]).toContain(
        status === "qualified" ? "qualified/stale" : "stale/corrected",
      );
    }
  });
});

describe("C2: adding a permit to a decided lead", () => {
  it.each(STATES)("refuses another location on a lead that is %s", async (state) => {
    const first = await addPermit();
    await DECIDED[state](first);
    const elsewhere = await addPermit();

    expect((await attach(first, elsewhere, state)).data).toBe("other_location");
    // Also refused by a trigger, past the function and the privileges.
    const forced = ownerInsert("lead_permits", {
      lead_id: (await leadOf(first))!.id,
      permit_id: elsewhere,
    });
    expect(forced.error).toMatchObject({ code: "23514", message: "other_location" });
    expect((await row(elsewhere)).research_status).toBe("new");
    expect(await leadOf(elsewhere)).toBeNull();
  });

  it.each(STATES)("asks, then records, for the same location on a lead that is %s", async (state) => {
    const first = await addPermit();
    await DECIDED[state](first);
    const later = await addPermit(await addressOf(first));

    expect((await attach(first, later)).data).toBe("confirm");
    expect((await attach(first, later, "in_research")).data).toBe("confirm");
    expect(await leadOf(later)).toBeNull();

    expect((await attach(first, later, state)).data).toBe("saved");
    expect((await row(later)).display_status).toBe(state);
    const added = (await eventsOfLead(first)).at(-1)!;
    expect(added).toMatchObject({
      kind: "permit_added",
      actor_id: admin.userId,
      actor_email: admin.email,
      reason: `Added permit ${(await row(later)).permit_number}`,
    });
    expect(added.permit_ids.toSorted()).toEqual([first, later].toSorted());
    expect(Date.parse(added.at)).not.toBeNaN();
  });

  it("leaves a lead still in research as free to group as before", async () => {
    const first = await ready();
    expect((await attach(first, await addPermit())).data).toBe("saved");
    expect((await eventsOfLead(first)).map((e) => e.kind)).toEqual([]);
  });

  it("when adding and marking incorrect arrive together", async () => {
    for (let i = 0; i < 8; i += 1) {
      const first = await addPermit();
      await qualifyPermit(admin.client, first, named());
      const later = await addPermit(await addressOf(first));
      // Both pages were opened before either acted.
      const seen = (await leadOf(first))!.updated_at;
      const [added, marked] = await Promise.all([
        attach(first, later, "qualified", seen),
        incorrect(first),
      ]);
      expect([added.data, marked.data].filter((r) => r === "saved")).toHaveLength(1);
      expect([added.data, marked.data]).toContain("stale");
    }
  });

  it("when adding and qualifying arrive together", async () => {
    for (let i = 0; i < 8; i += 1) {
      const first = await ready();
      const later = await addPermit(await addressOf(first));
      const seen = (await leadOf(first))!;
      const [added, qualified] = await Promise.all([
        attach(first, later),
        qualifyAt(seen.id, seen.updated_at),
      ]);
      const statuses = [(await row(first)).research_status, (await row(later)).research_status];
      const won = (qualified.data as { status: string }).status;
      expect([`${added.data}/${won}`]).toContain(
        won === "qualified" ? (added.data === "confirm" ? "confirm/qualified" : "stale/qualified") : "saved/stale",
      );
      expect(statuses).toEqual(won === "qualified" ? ["qualified", "new"] : ["in_research", "in_research"]);
    }
  });

  it("when the permit being added is corrected at the same time", async () => {
    for (let i = 0; i < 8; i += 1) {
      const first = await addPermit();
      await qualifyPermit(admin.client, first, named());
      // Only permits past New can be corrected, so this one was researched and taken out.
      const later = await addPermit(await addressOf(first));
      ownerWrite(
        `update public.permits set research_status = 'in_research' where id = ${sqlText(later)}`,
      );
      const [, corrected] = await Promise.all([
        attach(first, later, "qualified"),
        correct(later, { address: street() }),
      ]);
      expect(["corrected", "stale"]).toContain(corrected.data);
      const joined = (await leadOf(later)) !== null;
      // Joined before the move, which then returns the lead; or refused because it had moved.
      if (joined) expect((await row(later)).research_status).toBe((await row(first)).research_status);
      else expect((await row(first)).research_status).toBe("qualified");
    }
  });
});

describe("an old page can't overwrite a newer decision", () => {
  const waiting = { waitingReason: "Newer note", recheckOn: "2099-02-01" };

  it("on a permit with no saved research", async () => {
    const id = await addPermit();
    const old = (await row(id)).updated_at;
    expect((await aside(id, old, "early_watch", waiting)).data).toBe("saved");

    const overwrite = await aside(id, old, "early_watch", { ...waiting, waitingReason: "Older note" });
    expect(overwrite.data).toBe("stale");
    const seen = await versionOf(id);
    expect((await aside(id, seen, "not_relevant", { reason: "Residential" })).data).toBe("saved");

    const undone = await admin.client.rpc("reopen_research", {
      p_permit_id: id,
      p_version: seen,
      p_reason: "",
    });
    expect(undone.data).toBe("stale");
    expect((await aside(id, seen, "early_watch", waiting)).data).toBe("stale");
    expect((await aside(id, null as never, "early_watch", waiting)).data).toBe("stale");
    expect((await row(id)).research_status).toBe("not_relevant");
  });
});

describe("what a permit shows as", () => {
  it("is incorrect, not qualified, and filters that way", async () => {
    const id = await addPermit();
    await qualifyPermit(admin.client, id, named());
    const listed = async (status: string) =>
      (
        await admin.client
          .from("permits")
          .select("id")
          .eq("id", id)
          .filter("display_status", "eq", status)
      ).data!.length;
    expect([await listed("qualified"), await listed("incorrect")]).toEqual([1, 0]);
    await incorrect(id);
    expect([await listed("qualified"), await listed("incorrect")]).toEqual([0, 1]);
    expect((await row(id)).display_status).toBe("incorrect");
  });
});

describe("every decision says who, when and why", () => {
  it("for each kind of event", async () => {
    const id = await ready();
    const lead = (await leadOf(id))!;
    await qualifyAt(lead.id, lead.updated_at);
    await incorrect(id, "Reason one");
    await reopen(id, "Reason two");
    await aside(id, await versionOf(id), "early_watch", {
      waitingReason: "Reason three",
      recheckOn: "2099-01-01",
    });
    await aside(id, await versionOf(id), "not_relevant", { reason: "Reason four" });
    await reopen(id, "");
    await save(id, completeDraft((await leadOf(id))!.business_name));
    const again = (await leadOf(id))!;
    await qualifyAt(again.id, again.updated_at);
    await correct(id, { address: street() }, "Reason five");

    const events = await eventsOfLead(id);
    expect(events.map((e) => [e.kind, e.reason])).toEqual([
      ["qualified", ""],
      ["marked_incorrect", "Reason one"],
      ["reopened", "Reason two"],
      ["early_watch", "Reason three"],
      ["not_relevant", "Reason four"],
      ["reopened", ""],
      ["qualified", ""],
      ["returned_by_correction", "Reason five"],
    ]);
    for (const event of events) {
      expect(event).toMatchObject({ actor_id: admin.userId, actor_email: admin.email });
    }
    const times = events.map((e) => Date.parse(e.at));
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });
});

describe("invisible text", () => {
  const characters = [
    "", " ", "\t\n", "\u00a0", "\u00ad", "\u034f", "\u061c", "\u115f", "\u1680", "\u17b4",
    "\u180e", "\u2000", "\u200b", "\u200d", "\u200f", "\u2028", "\u202e", "\u2060", "\u2064",
    "\u206f", "\u2800", "\u3000", "\u3164", "\ufe0f", "\ufeff", "\uffa0", "\u{e0041}",
    "a", "é", "0", ".", "a\u200bb", "漢", "\u{1f600}",
  ];

  it("is judged the same by the screens and the database", () => {
    const answers = ownerSql(
      `select string_agg(case when private.is_blank(v) then '1' else '0' end, '' order by n)
         from json_array_elements_text(${sqlText(JSON.stringify(characters))}::json)
              with ordinality as t(v, n)`,
    );
    expect(answers).toBe(characters.map((c) => (isBlank(c) ? "1" : "0")).join(""));
  });

  it.each(["businessName", "askForTitle", "reason", "evidenceDetail"])(
    "is refused as %s",
    async (field) => {
      const id = await addPermit();
      const { error } = await save(id, { ...completeDraft(named()), [field]: "\u200b" });
      expect(error?.code).toBe("23514");
      expect(await leadOf(id)).toBeNull();
    },
  );

  it("is refused in every other place a person types", async () => {
    const id = await addPermit();
    const version = await versionOf(id);
    const blank = "\u200b\u2060";
    const attempts = [
      await aside(id, version, "early_watch", { waitingReason: blank, recheckOn: "2099-01-01" }),
      await aside(id, version, "early_watch", {
        waitingReason: "x",
        estimatedOpening: blank,
        recheckOn: "2099-01-01",
      }),
      await aside(id, version, "not_relevant", { reason: blank }),
      await save(id, {
        ...completeDraft(named()),
        contacts: { phone: { value: blank, state: "not_researched", confirmation: "now" } },
      }),
      await save(id, {
        ...completeDraft(named()),
        details: { squareFootage: { value: blank, source: "permit" } },
      }),
    ];
    const done = await addPermit();
    await qualifyPermit(admin.client, done, named());
    attempts.push(await reopen(done, blank), await incorrect(done, blank));
    attempts.push(await correct(done, { city: "Elsewhere" }, blank));
    expect(attempts.map((a) => a.error?.code)).toEqual(Array(attempts.length).fill("23514"));

    for (const extra of [{ permit_number: blank }, { city: blank }, { description: blank }]) {
      const added = await service.from("permits").insert(permitRow(street(), extra));
      expect(added.error?.code).toBe("23514");
    }
    expect((await row(done)).research_status).toBe("qualified");
  });
});

describe("the server key", () => {
  it("can't forge a qualification, hide a finding or change a verified contact", async () => {
    const id = await addPermit();
    const leadId = await qualifyPermit(admin.client, id, named());
    const before = await leadOf(id);
    const forged = "00000000-0000-0000-0000-000000000001";
    const contacts = () => service.from("lead_contacts").select("*").eq("lead_id", leadId);
    const phoneBefore = (await contacts()).data;

    const attempts = [
      await service.from("leads").update({ qualified_by: forged }).eq("id", leadId),
      await service.from("leads").update({ qualified_at: "2020-01-01T00:00:00Z" }).eq("id", leadId),
      await service
        .from("leads")
        .update({
          invalidated_at: new Date().toISOString(),
          invalidated_by: forged,
          invalidated_reason: "x",
        })
        .eq("id", leadId),
      await service.from("lead_contacts").update({ value: "703-555-9999" }).eq("lead_id", leadId),
      await service.from("lead_contacts").delete().eq("lead_id", leadId),
      await service.from("leads").delete().eq("id", leadId),
      await service.from("leads").insert({ main_permit_id: id }),
      await service.from("lead_permits").delete().eq("lead_id", leadId),
      await service
        .from("early_watch")
        .insert({ permit_id: id, waiting_reason: "x", recheck_on: "2099-01-01" }),
      await service.from("lead_events").insert({ permit_ids: [id], kind: "qualified" }),
    ];
    expect(attempts.map((a) => a.error?.code)).toEqual(Array(attempts.length).fill("42501"));
    expect(await leadOf(id)).toEqual(before);
    expect((await contacts()).data).toEqual(phoneBefore);
  });

  it.each(["leads", "lead_permits", "lead_contacts", "early_watch", "lead_events"])(
    "can't empty %s",
    (table) => {
      const emptied = ownerWrite(`begin; set local role service_role; truncate public.${table} cascade`);
      expect(emptied.error?.code).toBe("42501");
    },
  );
});
