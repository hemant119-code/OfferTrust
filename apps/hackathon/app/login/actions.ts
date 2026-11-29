"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { demoAccounts } from "@/lib/demo-accounts";

/** Calls Auth.js signIn; auth failures go back to the login page, while the success redirect error is rethrown. */
async function authenticate(email: FormDataEntryValue | null, password: FormDataEntryValue | null) {
  try {
    await signIn("credentials", { email, password, redirectTo: "/dashboard" });
  } catch (error) {
    if (error instanceof AuthError) redirect("/login?error=1");
    throw error;
  }
}

export async function login(form: FormData) {
  await authenticate(form.get("email"), form.get("password"));
}

/** One-click sign-in for seeded demo accounts. Works only when DEMO_MODE is "true" and the email is a known demo account. */
export async function loginDemo(form: FormData) {
  const email = form.get("email");
  if (process.env.DEMO_MODE !== "true" || !demoAccounts.some((account) => account.email === email)) {
    redirect("/login?error=1");
  }
  await authenticate(email, "Demo@123");
}
