import { BUSINESS_TYPES, PROJECT_TYPES, type BusinessType, type ProjectType } from "@/lib/domain";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/ui/statuses";

export interface LeadFilters {
  q: string;
  county: string;
  type: BusinessType | "";
  project: ProjectType | "";
  status: LeadStatus | "";
  page: number;
}

type Params = Record<string, string | string[] | undefined>;

/** Anything in the address that isn't understood is ignored. */
export function parseLeadFilters(params: Params): LeadFilters {
  const one = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const type = one("type");
  const project = one("project");
  const status = one("status");
  const page = Number(one("page"));
  return {
    q: one("q").slice(0, 100),
    county: one("county").slice(0, 100),
    type: Object.hasOwn(BUSINESS_TYPES, type) ? (type as BusinessType) : "",
    project: Object.hasOwn(PROJECT_TYPES, project) ? (project as ProjectType) : "",
    status: Object.hasOwn(LEAD_STATUSES, status) ? (status as LeadStatus) : "",
    page: Number.isInteger(page) && page > 1 && page <= 100_000 ? page : 1,
  };
}

export function leadsHref(filters: LeadFilters, page: number): string {
  const params = new URLSearchParams();
  for (const key of ["q", "county", "type", "project", "status"] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/leads?${query}` : "/leads";
}
