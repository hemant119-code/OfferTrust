import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { registerCompany } from "./actions";
import { InviteForm } from "./invite-form";
import Link from "next/link";

export default async function Company({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser("COMPANY_ADMIN");
  const { error } = await searchParams;
  const company =
    user.companyId &&
    (await db.company.findUnique({
      where: { id: user.companyId },
      select: { legalName: true, status: true, officialDomains: true },
    }));
  return (
    <Workspace user={user} title="Company workspace">
      {company ? (
        <section className="card">
          <h2>Organization details</h2>
          <p className="mt-3">
            {company.legalName} · {company.status} · {company.officialDomains.join(", ")}
          </p>
        </section>
      ) : (
        <section className="card stack">
          <h2>Register your organization</h2>
          {error && (
            <p role="alert" className="error">
              Check the registration ID and confirm your website and official domains match your email.
            </p>
          )}
          <form action={registerCompany} className="stack">
            <label>
              Legal name <input name="legalName" maxLength={100} required />
            </label>
            <label>
              Brand name <input name="brandName" maxLength={100} required />
            </label>
            <label>
              Website{" "}
              <input name="website" type="url" placeholder="https://example.com" maxLength={220} required />
            </label>
            <label>
              CIN or GSTIN <input name="registrationId" maxLength={21} required />
            </label>
            <label>
              Official email domains, separated by commas{" "}
              <input name="officialDomains" maxLength={500} required />
            </label>
            <label className="flex items-center">
              <input className="w-auto min-h-0" name="neverChargesFees" type="checkbox" defaultChecked /> We
              never charge candidates a fee.
            </label>
            <button className="button justify-self-start">Submit for verification</button>
          </form>
        </section>
      )}
      {company && company.status === "VERIFIED" && <InviteForm />}
      {company && (
        <Link href="/company/audit" className="button button-outline justify-self-start">
          Company audit trail
        </Link>
      )}
    </Workspace>
  );
}
