"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { demoAccounts } from "@/lib/demo-accounts";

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

export async function loginDemo(form: FormData) {
  const email = form.get("email");
  if (process.env.DEMO_MODE !== "true" || !demoAccounts.some((account) => account.email === email)) {
    redirect("/login?error=1");
  }
  await authenticate(email, "Demo@123");
}
