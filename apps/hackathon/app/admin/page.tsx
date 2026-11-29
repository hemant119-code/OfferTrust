import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { organizationChecks } from "@/lib/organizations";
import { reviewCompany } from "./actions";
import { LedgerCheck } from "./ledger-check";

export default async function Admin({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser("ADMIN");
  const { error } = await searchParams;
  const companies = await db.company.findMany({
    select: {
      id: true, legalName: true, status: true, website: true, officialDomains: true, registrationId: true,
      members: { where: { role: "COMPANY_ADMIN" }, select: { email: true } },
    },
    orderBy: { legalName: "asc" },
  });
  const cases = await db.fraudCase.findMany({
    orderBy: { createdAt: "desc" }, take: 30,
    select: { id: true, reason: true, offer: { select: {
      offerCode: true, role: true, fraudScore: true, verificationStatus: true,
      company: { select: { brandName: true } },
    } } },
  });
  return (
    <Workspace user={user} title="Platform administration">
      <LedgerCheck />
      <section className="card stack"><h2>Organizations</h2>
        {error && <p className="error" role="alert">The verification could not be recorded. Check the organization’s details.</p>}
        <ul className="data-list">
          {companies.map((company) => {
            const checks = organizationChecks(company, company.members[0]?.email);
            return (
              <li key={company.id}><strong>{company.legalName}</strong>{company.status}
                {company.status === "PENDING" && <>
                  <p className="mt-1">Website domain {checks.domain ? "matches company admin" : "needs confirmation"} · CIN/GSTIN format {checks.registrationId ? "valid" : "invalid"}</p>
                  <div className="actions mt-3">
                    {checks.domain && checks.registrationId && (
                      <form action={reviewCompany.bind(null, company.id, "approve")}>
                        <button className="button">Approve</button>
                      </form>
                    )}
                    <form action={reviewCompany.bind(null, company.id, "reject")}>
                      <button className="button button-outline">Reject</button>
                    </form>
                  </div>
                </>}
              </li>
            );
          })}
        </ul>
        {!companies.length && <p>No organizations registered.</p>}
      </section>
      <section className="card stack"><h2>Document cases</h2>
        {cases.length ? <ul className="data-list">{cases.map(({ id, reason, offer }) => (
          <li key={id}>
            <strong>{offer.company.brandName} · {offer.role}</strong>
            <p>{offer.offerCode} · {reason} · Risk {offer.fraudScore ?? "unscored"}</p>
            <a className="underline" href={`/api/offers/${offer.offerCode}/document`}>Download case evidence</a>
          </li>
        ))}</ul> : <p>No document cases.</p>}
      </section>
    </Workspace>
  );
}
