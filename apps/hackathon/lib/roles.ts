import type { Role } from "@prisma/client";

export const dashboards = {
  CANDIDATE: "/candidate",
  HR: "/hr",
  COMPANY_ADMIN: "/company",
  COORDINATOR: "/coordinator",
  ADMIN: "/admin",
} as const satisfies Record<Role, string>;

export const roleLabels = {
  CANDIDATE: "Candidate",
  HR: "Recruiter",
  COMPANY_ADMIN: "Company admin",
  COORDINATOR: "Placement coordinator",
  ADMIN: "Platform admin",
} satisfies Record<Role, string>;

/** Matches the role's dashboard path or a sub-path; the "/" boundary stops "/hr" from matching "/hrx". */
export function canAccessDashboard(role: Role, path: string) {
  return path === dashboards[role] || path.startsWith(dashboards[role] + "/");
}
