import { redirect } from "next/navigation";
import { Landing } from "@/components/public/landing";
import { getViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";
import { publicSiteEnabled } from "@/lib/public-site";

export default async function Home() {
  const viewer = await getViewer();
  if (viewer) redirect(homePathFor(viewer.role));
  if (!publicSiteEnabled()) redirect("/login");
  return <Landing />;
}
