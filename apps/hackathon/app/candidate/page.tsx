import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import Link from "next/link";
import { RiskSummary } from "@/components/risk-summary";
import { fraudSignals, summarizeRisk } from "@/lib/fraud-rules";
import { effectiveVerification, statusLabels } from "@/lib/offer-status";

export default async function Candidate() {
  const user = await requireUser("CANDIDATE");
  const profile = await db.candidateProfile.findUnique({
    where: { userId: user.id },
    select: { candidateCode: true, user: { select: { institution: { select: { name: true } } } } },
  });
  const offers = await db.offer.findMany({
    where: { candidateId: user.id },
    select: {
      offerCode: true,
      role: true,
      ctc: true,
      fixed: true,
      variable: true,
      offerStatus: true,
      verificationStatus: true,
      expiresAt: true,
      fraudSignals: true,
      reviewRequest: { select: { decisionNote: true } },
      company: { select: { brandName: true, status: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const money = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });
  return (
    <Workspace user={user} title="Candidate workspace">
      <section className="card">
        <h2>Your profile</h2>
        <p className="mt-3">{profile?.user.institution?.name ?? "No institution selected"}</p>
        {profile && (
          <p>
            OfferTrust ID <strong>{profile.candidateCode}</strong>
          </p>
        )}
      </section>
      <section className="card stack">
        <h2>My offers</h2>
        <div className="actions">
          <Link href="/candidate/upload" className="button button-outline">
            Upload an offer
          </Link>
          <Link href="/candidate/privacy" className="button button-outline">
            Manage privacy
          </Link>
        </div>
        {offers.length ? (
          <ul className="data-list">
            {offers.map((offer) => {
              const result = fraudSignals.safeParse(offer.fraudSignals);
              return (
                <li key={offer.offerCode}>
                  <strong>
                    {offer.role} · {offer.company.brandName}
                  </strong>
                  <p>
                    {money.format(offer.ctc)} CTC · {money.format(offer.fixed)} fixed ·{" "}
                    {money.format(offer.variable)} variable
                  </p>
                  <p>
                    {offer.company.status === "BLACKLISTED"
                      ? "Employer blacklisted"
                      : statusLabels[effectiveVerification(offer)]}{" "}
                    · {statusLabels[offer.offerStatus]}
                  </p>
                  <div className="actions mt-2">
                    <Link className="underline" href={`/candidate/${offer.offerCode}`}>
                      Manage offer
                    </Link>
                    <Link className="underline" href={`/verify/${offer.offerCode}`}>
                      Verify {offer.offerCode}
                    </Link>
                    <a className="underline" href={`/api/offers/${offer.offerCode}/document`}>
                      Download PDF
                    </a>
                  </div>
                  {offer.reviewRequest?.decisionNote && (
                    <p className="mt-2">Review note: {offer.reviewRequest.decisionNote}</p>
                  )}
                  {result.success && (
                    <details className="mt-2">
                      <summary className="cursor-pointer">Document risk signals</summary>
                      <RiskSummary {...summarizeRisk(result.data)} />
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p>Signed and uploaded offers will appear here.</p>
        )}
      </section>
    </Workspace>
  );
}
