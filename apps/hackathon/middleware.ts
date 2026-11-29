import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import authConfig from "@/auth.config";
import { canAccessDashboard, dashboards } from "@/lib/roles";

const { auth } = NextAuth(authConfig);

export default auth((request) => {
  const role = request.auth?.user.role;
  if (!role) return NextResponse.redirect(new URL("/login", request.url));
  if (!canAccessDashboard(role, request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL(dashboards[role], request.url));
  }
});

export const config = {
  runtime: "nodejs",
  matcher: ["/candidate/:path*", "/hr/:path*", "/company/:path*", "/coordinator/:path*", "/admin/:path*"],
};
