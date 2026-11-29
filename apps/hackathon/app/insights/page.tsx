import Link from "next/link";
import { BarList, RangeChart } from "@/components/charts";
import { Stat } from "@/components/count-up";
import { db } from "@/lib/db";
import {
  compensationBuckets,
  formatDuration,
  median,
  minContributors,
  minSealedForRate,
  rescissionRate,
  type Contribution,
} from "@/lib/insights";
import { subjectLabels } from "@/lib/investigation-rules";

export const metadata = { title: "Platform insights" };
export const dynamic = "force-dynamic";

const verdictLabels = {
  VERIFIED: "Verified",
  PENDING_VERIFICATION: "Awaiting verification",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
} as const;
const reviewLabels = {
  CONFIRMED: "Issued by us",
  DENIED: "Not issued by us",
  OPEN: "Awaiting employer",
} as const;
const month = (value: Date) =>
  value.toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

export default async function Insights() {
  if (!process.env.DATABASE_URL) {
    return (
      <main className="shell section">
        <h1>Insights are offline</h1>
        <p>Figures will be available when the database is connected.</p>
      </main>
    );
  }
  const sealedWhere = {
    source: "ISSUED_BY_COMPANY",
    signature: { not: null },
    company: { status: "VERIFIED" },
  } as const;
  const [
    sealed,
    uploads,
    verdicts,
    reviews,
    entries,
    decided,
    appeals,
    sealedByCompany,
    rescindedByCompany,
    contributions,
  ] = await Promise.all([
    db.offer.count({ where: { source: "ISSUED_BY_COMPANY", signature: { not: null } } }),
    db.offer.count({ where: { source: "UPLOADED_BY_CANDIDATE" } }),
    db.offer.groupBy({ by: ["verificationStatus"], _count: { _all: true } }),
    db.verificationRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    db.blacklistEntry.groupBy({ by: ["subjectType"], where: { status: "ACTIVE" }, _count: { _all: true } }),
    db.investigation.findMany({
      where: { decidedAt: { not: null } },
      select: { createdAt: true, decidedAt: true },
    }),
    db.appeal.groupBy({ by: ["status"], _count: { _all: true } }),
    db.offer.groupBy({ by: ["companyId"], where: sealedWhere, _count: { _all: true } }),
    db.offer.groupBy({
      by: ["companyId"],
      where: { ...sealedWhere, offerStatus: "WITHDRAWN", withdrawnBy: "COMPANY" },
      _count: { _all: true },
    }),
    // Only verified offers from verified employers whose candidates opted in to aggregate insights.
    db.offer.findMany({
      where: {
        verificationStatus: "VERIFIED",
        candidateId: { not: null },
        company: { status: "VERIFIED" },
        candidate: { candidate: { contributeToInsights: true } },
      },
      select: {
        candidateId: true,
        role: true,
        location: true,
        ctc: true,
        createdAt: true,
        company: { select: { brandName: true } },
      },
    }),
  ]);

  const rows: Contribution[] = contributions.map(
    ({ candidateId, company, role, location, ctc, createdAt }) => ({
      candidateId: candidateId!,
      company: company.brandName,
      role: role.trim(),
      location: location.trim(),
      ctc,
      createdAt,
    }),
  );
  const byCompany = compensationBuckets(rows, "company");
  const byRole = compensationBuckets(rows, "role");
  const byLocation = compensationBuckets(rows, "location");
  const contributors = new Set(rows.map(({ candidateId }) => candidateId)).size;
  const dates = rows.map(({ createdAt }) => createdAt.getTime());

  const rateCompanies = sealedByCompany.filter(({ _count }) => _count._all >= minSealedForRate);
  const names = new Map(
    (
      await db.company.findMany({
        where: { id: { in: rateCompanies.map(({ companyId }) => companyId) } },
        select: { id: true, brandName: true },
      })
    ).map(({ id, brandName }) => [id, brandName]),
  );
  const rescinded = new Map(rescindedByCompany.map(({ companyId, _count }) => [companyId, _count._all]));
  const rates = rateCompanies
    .map(({ companyId, _count }) => {
      const rate = rescissionRate(_count._all, rescinded.get(companyId) ?? 0) ?? 0;
      return { label: names.get(companyId) ?? "Company", value: rate, display: `${rate}% of ${_count._all}` };
    })
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

  const moderation = median(
    decided.map(({ createdAt, decidedAt }) => decidedAt!.getTime() - createdAt.getTime()),
  );
  const appealCount = (status: string) =>
    appeals.find((appeal) => appeal.status === status)?._count._all ?? 0;
  const decidedAppeals = appealCount("UPHELD") + appealCount("OVERTURNED");
  const listed = entries.reduce((total, { _count }) => total + _count._all, 0);

  return (
    <main className="shell section stack">
      <h1>Platform insights</h1>
      <p className="intro">
        Live figures from OfferTrust. Fraud and moderation numbers are public by design. Compensation comes
        only from verified offers whose candidates chose to contribute, and a group appears only once{" "}
        {minContributors} different people are in it.
      </p>

      <section className="stat-grid" aria-label="Headline figures">
        <Stat value={sealed} label="Offers sealed" note="Signed by a verified employer" />
        <Stat
          value={uploads}
          label="Candidate letters checked"
          note="Uploaded for review. Public PDF checks are not stored."
        />
        <Stat value={listed} label="Confirmed blacklist entries" note="Each approved by two admins" />
        <Stat
          value={formatDuration(moderation)}
          label="Median time to a case decision"
          note={`${decided.length} decided case${decided.length === 1 ? "" : "s"}`}
        />
        <Stat
          value={`${appealCount("OVERTURNED")}/${decidedAppeals}`}
          label="Appeals overturned"
          note={`${appealCount("PENDING")} under review`}
        />
      </section>

      <div className="step-grid !mt-0">
        <section className="card stack">
          <h2 className="card-title">Offer verdicts</h2>
          <BarList
            label="Offers by verification verdict"
            rows={(Object.keys(verdictLabels) as (keyof typeof verdictLabels)[]).map((status) => ({
              label: verdictLabels[status],
              value: verdicts.find((row) => row.verificationStatus === status)?._count._all ?? 0,
            }))}
          />
        </section>
        <section className="card stack">
          <h2 className="card-title">Employer reviews of uploads</h2>
          <BarList
            label="Employer review outcomes"
            rows={(Object.keys(reviewLabels) as (keyof typeof reviewLabels)[]).map((status) => ({
              label: reviewLabels[status],
              value: reviews.find((row) => row.status === status)?._count._all ?? 0,
            }))}
          />
        </section>
      </div>

      <div className="step-grid !mt-0">
        <section className="card stack">
          <h2 className="card-title">Blacklist by type</h2>
          <BarList
            label="Active blacklist entries by type"
            rows={entries
              .map(({ subjectType, _count }) => ({ label: subjectLabels[subjectType], value: _count._all }))
              .sort((a, b) => b.value - a.value)}
          />
          <Link href="/blacklist" className="underline">
            See the public blacklist
          </Link>
        </section>
        <section className="card stack">
          <h2 className="card-title">Offers withdrawn by the employer</h2>
          {rates.length ? (
            <BarList label="Rescission rate by company" rows={rates} />
          ) : (
            <p className="muted">No company has {minSealedForRate} sealed offers yet.</p>
          )}
          <small className="muted">
            Shown only for verified companies with at least {minSealedForRate} sealed offers.
          </small>
        </section>
      </div>

      <section className="card stack">
        <h2>Compensation</h2>
        {rows.length ? (
          <p>
            Based on {rows.length} verified offer{rows.length === 1 ? "" : "s"} from {contributors}{" "}
            {contributors === 1 ? "person" : "people"} who opted in,
            {` ${month(new Date(Math.min(...dates)))} to ${month(new Date(Math.max(...dates)))}`}. Figures are
            rounded to ₹10,000 after a small fixed adjustment, and no individual offer is shown.
          </p>
        ) : (
          <p>No one has opted in yet.</p>
        )}
        <h3 className="font-semibold">By employer</h3>
        <RangeChart label="Annual CTC by employer" buckets={byCompany.buckets} />
        {byCompany.suppressed > 0 && (
          <small className="muted">
            {byCompany.suppressed} employer{byCompany.suppressed === 1 ? " has" : "s have"} fewer than{" "}
            {minContributors} contributors and {byCompany.suppressed === 1 ? "is" : "are"} not named.
          </small>
        )}
        <h3 className="font-semibold">By role</h3>
        <RangeChart label="Annual CTC by role" buckets={byRole.buckets} />
        <h3 className="font-semibold">By location</h3>
        <RangeChart label="Annual CTC by location" buckets={byLocation.buckets} />
        <p className="muted">
          Candidates can opt in or out at any time under <strong>Manage privacy</strong>. Withdrawing removes
          their offers from the next page load.
        </p>
      </section>
    </main>
  );
}
