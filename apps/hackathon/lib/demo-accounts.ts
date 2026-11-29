import type { Role } from "@prisma/client";

/**
 * True when an account must not be used because it is fictional and demo mode is off. An account counts as
 * fictional if the seed flagged it (isDemo, which covers generated cohorts) or it is on the list below.
 */
export function demoAccessRefused(user: { email: string; isDemo: boolean }, demoMode: boolean) {
  return !demoMode && (user.isDemo || demoEmails.has(user.email.toLowerCase()));
}

export const demoAccounts = [
  // Candidates
  { email: "ananya@student.test", name: "Ananya Rao", role: "CANDIDATE" },
  { email: "ravi@student.test", name: "Ravi Shah", role: "CANDIDATE" },
  { email: "deepika@student.test", name: "Deepika Nair", role: "CANDIDATE" },
  { email: "aryan@student.test", name: "Aryan Kapoor", role: "CANDIDATE" },
  { email: "simran@student.test", name: "Simran Gill", role: "CANDIDATE" },
  { email: "rahul@student.test", name: "Rahul Verma", role: "CANDIDATE" },
  { email: "preethi@student.test", name: "Preethi Kumar", role: "CANDIDATE" },
  { email: "nikhil@student.test", name: "Nikhil Desai", role: "CANDIDATE" },
  { email: "fatima@student.test", name: "Fatima Sheikh", role: "CANDIDATE" },
  { email: "siddharth@student.test", name: "Siddharth Nag", role: "CANDIDATE" },
  { email: "lavanya@student.test", name: "Lavanya Suresh", role: "CANDIDATE" },
  // HR / recruiters
  { email: "priya.hr@acme.test", name: "Priya Mehta", role: "HR" },
  { email: "hr@globex.test", name: "Jordan Sen", role: "HR" },
  { email: "hr@initech.test", name: "Sam Roy", role: "HR" },
  { email: "hr@veridian.test", name: "Naina Bose", role: "HR" },
  { email: "hr@pinnacle.test", name: "Arvind Khanna", role: "HR" },
  { email: "hr@zephyr.test", name: "Tanya Pillai", role: "HR" },
  { email: "hr@vertex.test", name: "Suresh Rajan", role: "HR" },
  { email: "hr@helios.test", name: "Meenakshi Das", role: "HR" },
  { email: "hr@nova.test", name: "Farhan Qureshi", role: "HR" },
  { email: "hr@apogee.test", name: "Lata Krishnan", role: "HR" },
  // Company admins
  { email: "admin@acme.test", name: "Mira Patel", role: "COMPANY_ADMIN" },
  { email: "admin@newfield.test", name: "Taylor Joshi", role: "COMPANY_ADMIN" },
  { email: "admin@globex.test", name: "Ramesh Nambiar", role: "COMPANY_ADMIN" },
  { email: "admin@veridian.test", name: "Sunita Ghosh", role: "COMPANY_ADMIN" },
  { email: "admin@pinnacle.test", name: "Vishal Sharma", role: "COMPANY_ADMIN" },
  { email: "admin@zephyr.test", name: "Chitra Murthy", role: "COMPANY_ADMIN" },
  { email: "admin@vertex.test", name: "Dinesh Reddy", role: "COMPANY_ADMIN" },
  { email: "admin@helios.test", name: "Pooja Agarwal", role: "COMPANY_ADMIN" },
  { email: "admin@nova.test", name: "Amit Saxena", role: "COMPANY_ADMIN" },
  { email: "admin@apogee.test", name: "Rekha Iyer", role: "COMPANY_ADMIN" },
  // Placement coordinators
  { email: "coordinator@northfield.test", name: "Kiran Das", role: "COORDINATOR" },
  { email: "coordinator@riverside.test", name: "Pradeep Nair", role: "COORDINATOR" },
  { email: "coordinator@eastview.test", name: "Swati Kulkarni", role: "COORDINATOR" },
  { email: "coordinator@summit.test", name: "Rajan Thomas", role: "COORDINATOR" },
  { email: "coordinator@lakeshore.test", name: "Divya Pillai", role: "COORDINATOR" },
  { email: "coordinator@meridian.test", name: "Harsh Malhotra", role: "COORDINATOR" },
  { email: "coordinator@westgate.test", name: "Anita Joshi", role: "COORDINATOR" },
  { email: "coordinator@highland.test", name: "Sanjay Kumar", role: "COORDINATOR" },
  { email: "coordinator@central.test", name: "Neha Pandey", role: "COORDINATOR" },
  { email: "coordinator@valleytech.test", name: "Rohit Menon", role: "COORDINATOR" },
  // Platform admins
  { email: "admin1@offertrust.test", name: "Avery Singh", role: "ADMIN" },
  { email: "admin2@offertrust.test", name: "Morgan Iyer", role: "ADMIN" },
  { email: "admin3@offertrust.test", name: "Robin Menon", role: "ADMIN" },
  { email: "admin4@offertrust.test", name: "Casey Bhatt", role: "ADMIN" },
  { email: "admin5@offertrust.test", name: "Jamie Nair", role: "ADMIN" },
  { email: "admin6@offertrust.test", name: "Alex Subramaniam", role: "ADMIN" },
  { email: "admin7@offertrust.test", name: "Sam Krishnamurthy", role: "ADMIN" },
] as const satisfies ReadonlyArray<{ email: string; name: string; role: Role }>;

const demoEmails = new Set<string>(demoAccounts.map(({ email }) => email));
