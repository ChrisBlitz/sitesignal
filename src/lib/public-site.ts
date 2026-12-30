/** The marketing pages stay off until the owner turns them on: they are drafts. */
export const publicSiteEnabled = () => process.env.PUBLIC_SITE === "1";
export const supportEmail = () => process.env.SUPPORT_EMAIL?.trim() || "";
