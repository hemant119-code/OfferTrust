import type { Role } from "@prisma/client";

export const demoAccounts = [
  { email: "ananya@student.test", name: "Ananya Rao", role: "CANDIDATE" },
  { email: "ravi@student.test", name: "Ravi Shah", role: "CANDIDATE" },
  { email: "priya.hr@acme.test", name: "Priya Mehta", role: "HR" },
  { email: "hr@globex.test", name: "Jordan Sen", role: "HR" },
  { email: "hr@initech.test", name: "Sam Roy", role: "HR" },
  { email: "admin@acme.test", name: "Mira Patel", role: "COMPANY_ADMIN" },
  { email: "admin@newfield.test", name: "Taylor Joshi", role: "COMPANY_ADMIN" },
  { email: "coordinator@northfield.test", name: "Kiran Das", role: "COORDINATOR" },
  { email: "admin1@offertrust.test", name: "Avery Singh", role: "ADMIN" },
  { email: "admin2@offertrust.test", name: "Morgan Iyer", role: "ADMIN" },
  { email: "admin3@offertrust.test", name: "Robin Menon", role: "ADMIN" },
] as const satisfies ReadonlyArray<{ email: string; name: string; role: Role }>;
