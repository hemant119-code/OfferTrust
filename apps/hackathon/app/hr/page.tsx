import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { issueOffer, withdrawCompanyOffer } from "./actions";
import Link from "next/link";
import { canWithdrawCompanyOffer, statusLabels } from "@/lib/offer-status";

export default async function Recruiter({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; issued?: string; withdrawn?: string; withdrawError?: string }>;
}) {
  const user = await requireUser("HR");
  const params = await searchParams;
  const company =
    user.companyId &&
    (await db.company.findUnique({
      where: { id: user.companyId },
      select: { brandName: true, status: true, officialDomains: true },
    }));
  const verified =
    company && company.status === "VERIFIED" && company.officialDomains.includes(user.email.split("@")[1]);
  const offers = user.companyId
    ? await db.offer.findMany({
        where: { companyId: user.companyId, issuedById: user.id },
        select: { offerCode: true, role: true, candidateName: true, offerStatus: true, statusReason: true },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
    : [];
  return (
    <Workspace user={user} title="Recruiter workspace">
      <section className="card">
        <h2>Your organization</h2>
        <p className="mt-3">{company ? company.brandName : "No organization assigned"}</p>
        {verified && <span className="role">Verified HR</span>}
      </section>
      {verified && (
        <div className="actions">
          <Link href="/hr/review" className="button button-outline">
            Review submitted letters
          </Link>
          <Link href="/hr/lookup" className="button button-outline">
            Look up a candidate
          </Link>
        </div>
      )}
      {verified && (
        <section className="card stack">
          <h2>Issue a signed offer</h2>
          {params.error && (
            <p role="alert" className="error">
              {params.error === "config"
                ? "Offers can’t be issued until the site address (APP_URL) is configured."
                : params.error === "text"
                  ? "A name, role or location uses characters the PDF font can’t print. Use Latin or Devanagari script."
                  : "The offer couldn’t be issued. Check the dates and compensation, then try again."}
            </p>
          )}
          {params.issued && offers.some((offer) => offer.offerCode === params.issued) && (
            <p role="status">
              Signed offer issued.{" "}
              <a className="underline" href={`/api/offers/${params.issued}/document`}>
                Download PDF
              </a>
            </p>
          )}
          <form className="stack" action={issueOffer}>
            <div className="step-grid mt-0">
              <label>
                Candidate name <input name="candidateName" maxLength={100} required />
              </label>
              <label>
                Candidate email <input name="candidateEmail" type="email" maxLength={254} required />
              </label>
              <label>
                Role <input name="role" maxLength={100} required />
              </label>
              <label>
                Location <input name="location" maxLength={85} required />
              </label>
              <label>
                Annual CTC (INR) <input name="ctc" type="number" min={1} required />
              </label>
              <label>
                Fixed (INR) <input name="fixed" type="number" min={0} required />
              </label>
              <label>
                Variable (INR) <input name="variable" type="number" min={0} defaultValue={0} required />
              </label>
              <label>
                Joining bonus (INR){" "}
                <input name="joiningBonus" type="number" min={0} defaultValue={0} required />
              </label>
              <label>
                Offer expiry <input name="expiresAt" type="date" required />
              </label>
              <label>
                Joining date <input name="joiningDate" type="date" required />
              </label>
            </div>
            <button className="button justify-self-start">Issue offer</button>
          </form>
        </section>
      )}
      <section className="card stack">
        <h2>Offers you issued</h2>
        {params.withdrawn && <p role="status">Offer withdrawn.</p>}
        {params.withdrawError && (
          <p role="alert" className="error">
            Check the reason and whether the offer can still be withdrawn.
          </p>
        )}
        {offers.length ? (
          <ul className="data-list">
            {offers.map((offer) => (
              <li key={offer.offerCode}>
                <strong>
                  {offer.role} · {offer.candidateName}
                </strong>
                <p>
                  {offer.offerCode} · {statusLabels[offer.offerStatus]}
                </p>
                <a className="underline" href={`/api/offers/${offer.offerCode}/document`}>
                  Download PDF
                </a>
                {offer.statusReason && <p>Withdrawal reason: {offer.statusReason}</p>}
                {verified && canWithdrawCompanyOffer(offer.offerStatus) && (
                  <details className="mt-2">
                    <summary className="cursor-pointer">Withdraw offer</summary>
                    <form action={withdrawCompanyOffer.bind(null, offer.offerCode)} className="stack mt-2">
                      <label>
                        Withdrawal reason <input name="reason" minLength={3} maxLength={500} required />
                      </label>
                      <button className="button button-outline justify-self-start">Confirm withdrawal</button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>Your issued offers will appear here.</p>
        )}
      </section>
    </Workspace>
  );
}
