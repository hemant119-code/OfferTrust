import { redirect } from "next/navigation";
import { requireUser } from "@/lib/access";
import { dashboards } from "@/lib/roles";

export default async function DashboardRedirect() {
  const user = await requireUser();
  redirect(dashboards[user.role]);
}
