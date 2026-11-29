import "server-only";
import type { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { dashboards } from "@/lib/roles";

export async function requireUser(role?: Role) {
  const session = await auth();
  if (!session?.user.id) redirect("/login");
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true, email: true, name: true, role: true, companyId: true,
      institutionId: true, isBlacklisted: true,
    },
  });
  if (!user || (user.isBlacklisted && user.role === "HR")) redirect("/login?blocked=1");
  if (role && user.role !== role) redirect(dashboards[user.role]);
  return user;
}
