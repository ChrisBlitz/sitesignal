import { BRAND_NAME } from "@/lib/brand";
import { telHref, type SentLead } from "@/lib/customer-leads/sent-lead";
import { dayOf, formatDay } from "@/lib/dates";
import { BUSINESS_TYPES, PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { DETAILS, DETAIL_KEYS, EVIDENCE_SOURCES, type EvidenceSource } from "@/lib/validation/lead";

/*
 * The report email. The admin preview shows exactly what this returns, and
 * sending uses the same function. Every value is escaped: nothing a researcher
 * or admin typed is ever read as markup.
 */

export interface ReportEmail {
  subject: string;
  html: string;
  text: string;
}

export const DISCLAIMER =
  "These are potential opportunities. We haven't confirmed that any of them is looking for cleaning services.";

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const checked = (instant: string | null | undefined) =>
  instant ? ` (verified ${formatDay(dayOf(new Date(instant)))})` : "";

/**
 * Where a customer reads this report after signing in. It is named by what it
 * holds, so the preview and the email are the same; it opens nothing by itself.
 */
export const reportLink = (appUrl: string | undefined, key: string) =>
  appUrl ? `${appUrl.replace(/\/$/, "")}/reports/${key}` : null;

/** What one lead says, as plain values. Both versions of the email are built from it. */
function describe(lead: SentLead) {
  const basedOn = [EVIDENCE_SOURCES[lead.evidenceSource as EvidenceSource], lead.evidenceDetail]
    .filter(Boolean)
    .join(": ");
  const contacts = lead.contacts.map((contact) => ({
    label: contact.type === "phone" ? "Phone" : "Email",
    value: contact.value,
    note: checked(contact.checkedAt),
    href: contact.type === "phone" ? telHref(contact.value) : `mailto:${contact.value}`,
  }));
  const extras = DETAIL_KEYS.flatMap((key) => {
    const detail = lead.details[key];
    if (!detail?.value) return [];
    // Anything not shown to be verified is never presented as fact.
    const note =
      detail.source === "permit"
        ? " (from the permit)"
        : detail.source === "verified" && detail.verifiedOn
          ? ` (verified ${formatDay(detail.verifiedOn)})`
          : " (estimate)";
    return [{ label: DETAILS[key], value: detail.value, note }];
  });
  return {
    name: lead.businessName,
    summary: `${BUSINESS_TYPES[lead.businessType as BusinessType]} in ${lead.city}, permit issued ${formatDay(lead.issueDate)}`,
    reason: lead.reason,
    basedOn,
    facts: [
      { label: "Ask for", value: lead.askForTitle, note: "", href: undefined },
      ...contacts,
      {
        label: "Address",
        value: [lead.address, lead.city, lead.state].filter(Boolean).join(", "),
        note: "",
        href: undefined,
      },
      {
        label: "Project type",
        value: PROJECT_TYPES[lead.projectType as ProjectType],
        note: "",
        href: undefined,
      },
      {
        label: "Permit",
        value: `${lead.permitNumber}, ${lead.authority}`,
        note: "",
        href: undefined,
      },
      ...extras.map((extra) => ({ ...extra, href: undefined })),
    ],
  };
}

export function renderReportEmail({
  recipientName,
  intro,
  leads,
  link = null,
}: {
  recipientName: string;
  intro: string | null;
  leads: SentLead[];
  link?: string | null;
}): ReportEmail {
  const count = leads.length;
  const noun = count === 1 ? "lead" : "leads";
  const counties = [...new Set(leads.map((lead) => `${lead.county} County`))].sort();
  const subject = `${count} new cleaning ${noun} in ${counties.join(" and ")}`;
  const first = recipientName.trim().split(/\s+/)[0];
  const greeting = first ? `Hi ${first},` : "Hi,";
  const opening = `Here ${count === 1 ? "is 1 prospect" : `are ${count} prospects`} from new building permits that ${count === 1 ? "fits" : "fit"} your service area and specialties.`;
  const closing = `Your leads are also in ${BRAND_NAME}.`;
  const items = leads.map(describe);

  const text = [
    greeting,
    ...(intro ? [intro] : []),
    opening,
    DISCLAIMER,
    ...items.map((item) =>
      [
        item.name,
        item.summary,
        item.reason,
        `Based on: ${item.basedOn}`,
        ...item.facts.map((fact) => `${fact.label}: ${fact.value}${fact.note}`),
      ].join("\n"),
    ),
    closing,
    ...(link ? [`Read this report when signed in: ${link}`] : []),
  ].join("\n\n");

  const paragraph = (value: string, style = "") =>
    `<p style="margin:0 0 12px;${style}">${escape(value).replace(/\r?\n/g, "<br>")}</p>`;
  const muted = "color:#5b6472;font-size:13px;";
  const lead = (item: ReturnType<typeof describe>) =>
    [
      `<div style="border-top:1px solid #e3e6ea;padding:16px 0 4px;">`,
      `<h2 style="margin:0;font-size:15px;">${escape(item.name)}</h2>`,
      paragraph(item.summary, muted),
      paragraph(item.reason),
      paragraph(`Based on: ${item.basedOn}`, muted),
      ...item.facts.map((fact) => {
        const value = fact.href
          ? `<a href="${escape(fact.href)}" style="color:#0f766e;">${escape(fact.value)}</a>`
          : escape(fact.value);
        return `<p style="margin:0 0 4px;">${escape(fact.label)}: ${value}<span style="${muted}">${escape(fact.note)}</span></p>`;
      }),
      `</div>`,
    ].join("");

  const html = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>`,
    `<body style="margin:0;padding:20px;background:#ffffff;color:#14213d;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;overflow-wrap:anywhere;">`,
    `<div style="max-width:560px;margin:0 auto;">`,
    paragraph(greeting),
    intro ? paragraph(intro) : "",
    paragraph(opening),
    paragraph(DISCLAIMER, muted),
    ...items.map(lead),
    `<div style="border-top:1px solid #e3e6ea;padding-top:16px;">${paragraph(closing, muted)}${
      link
        ? `<p style="margin:0 0 12px;"><a href="${escape(link)}" style="color:#0f766e;">Read this report in your account</a></p>`
        : ""
    }</div>`,
    `</div></body></html>`,
  ].join("");

  return { subject, html, text };
}
