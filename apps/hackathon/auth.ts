import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { z } from "zod";
import authConfig from "@/auth.config";
import { db } from "@/lib/db";
import { allowRequest } from "@/lib/rate-limit";
import { demoAccounts } from "@/lib/demo-accounts";

import { minute } from "@/lib/time";

const input = z.object({
  email: z
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  password: z
    .string()
    .min(1)
    .max(72)
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72),
});
// Compared against when the email is unknown, so a missing account costs the same bcrypt time as a wrong password.
const dummyHash = "$2b$12$LQv3c1yqBWVHxkd0LHAkCOGx0J5q/jrKQKnbRIvVnHY/R5LiwtY5u";
const seededEmails = new Set<string>(demoAccounts.map(({ email }) => email));

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      /**
       * Email and password sign-in, rate limited per IP (60/min) and per account (10/min).
       * Seeded demo accounts are refused unless DEMO_MODE is "true".
       */
      async authorize(credentials, request) {
        const parsed = input.safeParse(credentials);
        if (!parsed.success) return null;

        const { email, password } = parsed.data;
        const address =
          request.headers.get("x-vercel-forwarded-for") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "local";
        if (
          !allowRequest(`login:ip:${address}`, 60, minute) ||
          !allowRequest(`login:account:${email}`, 10, minute)
        )
          return null;
        if (seededEmails.has(email) && process.env.DEMO_MODE !== "true") return null;

        const user = await db.user.findUnique({
          where: { email },
          select: { id: true, name: true, email: true, role: true, passwordHash: true },
        });
        const valid = await compare(password, user?.passwordHash ?? dummyHash);
        // Blacklisted recruiters can still sign in, but requireUser confines them to /cases to reply or appeal.
        if (!valid || !user) return null;
        return { id: user.id, name: user.name, email: user.email, role: user.role };
      },
    }),
  ],
});
