import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "@/auth.config";
import { canAccessDashboard, dashboards } from "@/lib/roles";

const { auth } = NextAuth(authConfig);

export default auth((request) => {
  const role = request.auth?.user.role;
  const destination = !role ? "/login" :
    canAccessDashboard(role, request.nextUrl.pathname) ? null : dashboards[role];
  if (destination) return new NextResponse(null, { status: 307, headers: { Location: destination } });
});

export const config = {
  runtime: "nodejs",
  matcher: ["/candidate/:path*", "/hr/:path*", "/company/:path*", "/coordinator/:path*", "/admin/:path*"],
};
