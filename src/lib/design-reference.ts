/**
 * The design reference pages hold fictional sample data, so they are off in
 * production builds unless a test run switches them on.
 */
export function isDesignReferenceEnabled(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV !== "production" || env.ENABLE_DESIGN_REFERENCE === "1";
}
