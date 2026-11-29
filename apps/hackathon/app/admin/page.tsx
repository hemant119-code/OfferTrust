import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { caseStatusLabels, requiredApprovals, subjectLabels } from "@/lib/investigation-rules";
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
      id: true,
      legalName: true,
      status: true,
      website: true,
      officialDomains: true,
      registrationId: true,
      members: { where: { role: "COMPANY_ADMIN" }, select: { email: true } },
    },
    orderBy: { legalName: "asc" },
  });
  const cases = await db.fraudCase.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      reason: true,
      offer: {
        select: {
          offerCode: true,
          role: true,
          fraudScore: true,
          verificationStatus: true,
          company: { select: { brandName: true } },
        },
      },
    },
  });
  const investigations = await db.investigation.findMany({
    orderBy: [{ updatedAt: "desc" }],
    take: 40,
    select: {
      id: true,
      subjectType: true,
      subjectLabel: true,
      status: true,
      createdAt: true,
      _count: { select: { reports: true, approvals: true } },
      entry: { select: { appeals: { where: { status: "PENDING" }, select: { id: true } } } },
    },
  });
  const order = ["SUBMITTED", "AWAITING_RESPONSE", "UNDER_INVESTIGATION", "BLACKLISTED", "DISMISSED"];
  investigations.sort(
    (left, right) =>
      Number(Boolean(right.entry?.appeals.length)) - Number(Boolean(left.entry?.appeals.length)) ||
      order.indexOf(left.status) - order.indexOf(right.status),
  );
  return (
    <Workspace user={user} title="Platform administration">
      <section className="card stack">
        <h2>Fraud investigations</h2>
        {investigations.length ? (
          <ul className="data-list">
            {investigations.map((item) => (
              <li key={item.id}>
                <Link href={`/admin/cases/${item.id}`} className="underline">
                  <strong>
                    {subjectLabels[item.subjectType]}:{" "}
                    {item.subjectLabel.length > 48 ? `${item.subjectLabel.slice(0, 48)}…` : item.subjectLabel}
                  </strong>
                </Link>
                <p>
                  {caseStatusLabels[item.status]} · {item._count.reports} report
                  {item._count.reports === 1 ? "" : "s"}
                  {item._count.approvals > 0 &&
                    item.status !== "BLACKLISTED" &&
                    ` · ${item._count.approvals}/${requiredApprovals} approvals`}
                  {item.entry?.appeals.length ? " · appeal pending" : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>No reports have been filed.</p>
        )}
      </section>
      <LedgerCheck />
      <section className="card stack">
        <h2>Organizations</h2>
        {error && (
          <p className="error" role="alert">
            The verification could not be recorded. Check the organization’s details.
          </p>
        )}
        <ul className="data-list">
          {companies.map((company) => {
            const checks = organizationChecks(company, company.members[0]?.email);
            return (
              <li key={company.id}>
                <strong>{company.legalName}</strong>
                {company.status}
                {company.status === "PENDING" && (
                  <>
                    <p className="mt-1">
                      Website domain {checks.domain ? "matches company admin" : "needs confirmation"} ·
                      CIN/GSTIN format {checks.registrationId ? "valid" : "invalid"}
                    </p>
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
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {!companies.length && <p>No organizations registered.</p>}
      </section>
      <section className="card stack">
        <h2>Document cases</h2>
        {cases.length ? (
          <ul className="data-list">
            {cases.map(({ id, reason, offer }) => (
              <li key={id}>
                <strong>
                  {offer.company.brandName} · {offer.role}
                </strong>
                <p>
                  {offer.offerCode} · {reason} · Risk {offer.fraudScore ?? "unscored"}
                </p>
                <a className="underline" href={`/api/offers/${offer.offerCode}/document`}>
                  Download case evidence
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p>No document cases.</p>
        )}
      </section>
    </Workspace>
  );
}
