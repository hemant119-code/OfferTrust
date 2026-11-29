import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "@/auth.config";
import { canAccessDashboard, dashboards } from "@/lib/roles";

const { auth } = NextAuth(authConfig);

/**
 * Coarse route guard for the dashboards: signed-out users go to /login, and users outside their role's area go
 * to their own dashboard. Server actions still enforce access themselves through requireUser.
 */
export default auth((request) => {
  const role = request.auth?.user.role;
  const destination = !role
    ? "/login"
    : canAccessDashboard(role, request.nextUrl.pathname)
      ? null
      : dashboards[role];
  if (destination) return NextResponse.redirect(new URL(destination, process.env.APP_URL || request.url));
});

export const config = {
  runtime: "nodejs",
  matcher: ["/candidate/:path*", "/hr/:path*", "/company/:path*", "/coordinator/:path*", "/admin/:path*"],
};
