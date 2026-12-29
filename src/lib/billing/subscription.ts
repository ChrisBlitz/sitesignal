/** What the database says a company's payments give it (private.subscription_access). */
export type Access = "active" | "grace" | "paused" | "none";

/** Whether reports and paid features continue. */
export const receivesService = (access: Access) => access === "active" || access === "grace";
