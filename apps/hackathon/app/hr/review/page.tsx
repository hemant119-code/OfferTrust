import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { RiskSummary } from "@/components/risk-summary";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { fraudSignals, summarizeRisk } from "@/lib/fraud-rules";
import { pageCount, pageNumber, pageWindow } from "@/lib/pagination";
import { Pager } from "@/components/pager";
import { reviewLetter } from "./actions";

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reviewed?: string; page?: string }>;
}) {
  const user = await requireUser("HR");
  const params = await searchParams;
  const company = user.companyId
    ? await db.company.findFirst({
        where: { id: user.companyId, status: "VERIFIED", officialDomains: { has: user.email.split("@")[1] } },
        select: { id: true },
      })
    : null;
  const page = pageNumber(params.page);
  const where = { offer: { companyId: company?.id ?? "" } };
  const total = company ? await db.verificationRequest.count({ where }) : 0;
  // OPEN sorts first (enum order), oldest open request first, offerId as a unique tiebreak for stable pages.
  const requests = company
    ? await db.verificationRequest.findMany({
        where,
        orderBy: [{ status: "asc" }, { createdAt: "asc" }, { offerId: "asc" }],
        ...pageWindow(page),
        select: {
          offerId: true,
          status: true,
          decisionNote: true,
          offer: {
            select: {
              offerCode: true,
              candidateName: true,
              role: true,
              ctc: true,
              fixed: true,
              variable: true,
              fraudSignals: true,
            },
          },
        },
      })
    : [];
  const money = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });
  return (
    <Workspace user={user} title="Verification requests">
      <Link href="/hr" className="underline">
        Back to recruiter workspace
      </Link>
      {params.error && (
        <p className="error" role="alert">
          Check the reason and whether the request is still open.
        </p>
      )}
      {params.reviewed && <p role="status">Review recorded.</p>}
      {!requests.length && <p className="card">No review requests for your company.</p>}
      {requests.map(({ offer, offerId, status, decisionNote }) => {
        const result = fraudSignals.safeParse(offer.fraudSignals);
        return (
          <article className="card stack" key={offerId}>
            <h2>{offer.role}</h2>
            <p>
              {offer.candidateName} · {offer.offerCode} · {status.toLowerCase()}
            </p>
            <p>
              {money.format(offer.ctc)} CTC · {money.format(offer.fixed)} fixed ·{" "}
              {money.format(offer.variable)} variable
            </p>
            <a href={`/api/offers/${offer.offerCode}/document`} className="underline">
              Download submitted PDF
            </a>
            {result.success && <RiskSummary {...summarizeRisk(result.data)} />}
            {status === "OPEN" ? (
              <div className="actions items-start">
                <form action={reviewLetter.bind(null, offerId, "CONFIRMED")}>
                  <button className="button">Confirm genuine</button>
                </form>
                <form className="stack" action={reviewLetter.bind(null, offerId, "DENIED")}>
                  <label>
                    Reason for denial <input name="note" maxLength={500} required />
                  </label>
                  <button className="button button-outline">Not issued by us</button>
                </form>
              </div>
            ) : (
              decisionNote && <p>Decision reason: {decisionNote}</p>
            )}
          </article>
        );
      })}
      <Pager
        label="Review request pages"
        page={page}
        pages={pageCount(total)}
        href={(next) => `/hr/review?page=${next}`}
      />
    </Workspace>
  );
}
