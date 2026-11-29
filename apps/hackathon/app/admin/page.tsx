import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { Pager } from "@/components/pager";
import { caseStatusLabels, openStatuses, requiredApprovals, subjectLabels } from "@/lib/investigation-rules";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { organizationChecks } from "@/lib/organizations";
import { pageCount, pageNumber, pageWindow } from "@/lib/pagination";
import { reviewCompany } from "./actions";
import { LedgerCheck } from "./ledger-check";

export default async function Admin({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; cases?: string; appeals?: string }>;
}) {
  const user = await requireUser("ADMIN");
  const params = await searchParams;
  const { error } = params;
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
  const casePage = pageNumber(params.cases);
  const appealPage = pageNumber(params.appeals);
  const caseSelect = {
    id: true,
    subjectType: true,
    subjectLabel: true,
    status: true,
    createdAt: true,
    _count: { select: { reports: true, approvals: true } },
    entry: { select: { appeals: { where: { status: "PENDING" }, select: { id: true } } } },
  } as const;
  // Actionable work is queried directly (oldest first, id as a tiebreak) and paginated, so an old open case
  // or appeal can never fall off the end of a "most recently updated" list.
  const openWhere = { status: { in: [...openStatuses] } };
  const appealWhere = { status: "PENDING" } as const;
  const [openCases, openTotal, appeals, appealTotal, decided] = await Promise.all([
    db.investigation.findMany({
      where: openWhere,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      ...pageWindow(casePage),
      select: caseSelect,
    }),
    db.investigation.count({ where: openWhere }),
    db.appeal.findMany({
      where: appealWhere,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      ...pageWindow(appealPage),
      select: {
        id: true,
        createdAt: true,
        entry: { select: { publicLabel: true, subjectType: true, investigationId: true } },
      },
    }),
    db.appeal.count({ where: appealWhere }),
    db.investigation.findMany({
      where: { status: { notIn: [...openStatuses] } },
      orderBy: [{ decidedAt: "desc" }, { id: "asc" }],
      take: 20,
      select: caseSelect,
    }),
  ]);
  const queueHref = (cases: number, appealsPage: number) => `/admin?cases=${cases}&appeals=${appealsPage}`;
  const caseList = (items: typeof openCases) => (
    <ul className="data-list">
      {items.map((item) => (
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
  );
  return (
    <Workspace user={user} title="Platform administration">
      <section className="card stack">
        <h2>Pending appeals</h2>
        <p className="muted">{appealTotal} pending, oldest first. Review an appeal from its case page.</p>
        {appeals.length ? (
          <ul className="data-list">
            {appeals.map((appeal) => (
              <li key={appeal.id}>
                <Link href={`/admin/cases/${appeal.entry.investigationId}`} className="underline">
                  <strong>
                    {subjectLabels[appeal.entry.subjectType]}: {appeal.entry.publicLabel}
                  </strong>
                </Link>
                <p>Filed {appeal.createdAt.toISOString().slice(0, 10)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p>No appeals are waiting.</p>
        )}
        <Pager
          label="Appeal pages"
          page={appealPage}
          pages={pageCount(appealTotal)}
          href={(next) => queueHref(casePage, next)}
        />
      </section>
      <section className="card stack">
        <h2>Open investigations</h2>
        <p className="muted">{openTotal} open, oldest first.</p>
        {openCases.length ? caseList(openCases) : <p>No open investigations.</p>}
        <Pager
          label="Open investigation pages"
          page={casePage}
          pages={pageCount(openTotal)}
          href={(next) => queueHref(next, appealPage)}
        />
      </section>
      <section className="card stack">
        <h2>Recently decided</h2>
        {decided.length ? caseList(decided) : <p>No decided cases yet.</p>}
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
