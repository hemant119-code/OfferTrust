import type { NextAuthConfig } from "next-auth";
import type { Role } from "@prisma/client";

/**
 * Provider-free Auth.js config shared by auth.ts and middleware.ts. Sessions are 8-hour JWTs that carry
 * the user's role, so middleware can route by role without a database lookup.
 */
export default {
  providers: [],
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  callbacks: {
    jwt({ token, user }) {
      if (user) token.role = (user as { role?: Role }).role;
      return token;
    },
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      session.user.role = token.role as Role;
      return session;
    },
  },
} satisfies NextAuthConfig;
