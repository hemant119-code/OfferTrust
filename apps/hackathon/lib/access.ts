import "server-only";
import type { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { dashboards } from "@/lib/roles";

/**
 * Server-side page guard. Reloads the user from the database on every call, so role changes
 * and blacklisting apply immediately, and redirects instead of returning when access fails.
 */
export async function requireUser(role?: Role, options: { allowBlacklisted?: boolean } = {}) {
  const session = await auth();
  if (!session?.user.id) redirect("/login");
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      companyId: true,
      institutionId: true,
      isBlacklisted: true,
    },
  });
  if (!user) redirect("/login");
  // A blacklisted recruiter keeps access only to the case pages, where they can reply or appeal.
  if (user.isBlacklisted && user.role === "HR" && !options.allowBlacklisted) redirect("/cases?blocked=1");
  if (role && user.role !== role) redirect(dashboards[user.role]);
  return user;
}
