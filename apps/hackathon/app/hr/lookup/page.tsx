import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { verifiedRecruiter } from "@/lib/recruiter-access";
import { LookupForm } from "./lookup-form";

export default async function CandidateLookup() {
  const user = await requireUser("HR");
  const verified = await verifiedRecruiter(db, user);
  return (
    <Workspace user={user} title="Candidate offer lookup">
      <Link href="/hr" className="underline">
        Back to recruiter workspace
      </Link>
      {verified ? (
        <LookupForm />
      ) : (
        <p className="card">Candidate lookup requires a verified recruiter account.</p>
      )}
    </Workspace>
  );
}
