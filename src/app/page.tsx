import { redirect } from "next/navigation";
import { getViewer } from "@/lib/permissions";
import { homePathFor } from "@/lib/permissions/routes";

export default async function Home() {
  const viewer = await getViewer();
  redirect(viewer ? homePathFor(viewer.role) : "/login");
}
