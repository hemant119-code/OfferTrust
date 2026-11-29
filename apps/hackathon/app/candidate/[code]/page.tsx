import Link from "next/link";
import { notFound } from "next/navigation";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { offerCodePattern } from "@/lib/crypto";
import { db } from "@/lib/db";
import {
  candidateTransitions,
  effectiveVerification,
  employerTrusted,
  statusLabels,
} from "@/lib/offer-status";
import { changeCandidateStatus } from "./actions";

const eventLabels: Record<string, string> = {
  SIGNED_OFFER_ISSUED: "Signed offer issued",
  UPLOAD_SUBMITTED: "Letter submitted for verification",
  LETTER_CONFIRMED: "Employer confirmed the letter",
  LETTER_DENIED: "Employer denied issuing the letter",
  OFFER_SNAPSHOT: "Existing offer added to the ledger",
};

export default async function OfferTimeline({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ updated?: string; error?: string; multiple?: string }>;
}) {
  const user = await requireUser("CANDIDATE");
  const [{ code }, status] = await Promise.all([params, searchParams]);
  if (!offerCodePattern.test(code)) notFound();
  const offer = await db.offer.findFirst({
    where: { offerCode: code, candidateId: user.id },
    select: {
      id: true,
      role: true,
      offerStatus: true,
      verificationStatus: true,
      expiresAt: true,
      statusReason: true,
      company: { select: { brandName: true, status: true } },
    },
  });
  if (!offer) notFound();
  const trusted = employerTrusted(offer);
  const transitions = candidateTransitions(offer);
  const [events, accepted] = await Promise.all([
    db.auditEvent.findMany({
      where: { entityType: "OFFER", entityId: offer.id },
      orderBy: { sequence: "desc" },
    }),
    transitions.includes("ACCEPTED")
      ? db.offer.findFirst({
          where: { candidateId: user.id, offerStatus: "ACCEPTED" },
          select: { id: true },
        })
      : null,
  ]);
  return (
    <Workspace user={user} title={offer.role}>
      <Link href="/candidate" className="underline">
        Back to My offers
      </Link>
      <section className="card stack">
        <h2>{offer.company.brandName}</h2>
        <p>
          {code} ·{" "}
          {trusted || effectiveVerification(offer) !== "VERIFIED"
            ? statusLabels[effectiveVerification(offer)]
            : "Employer no longer verified"}{" "}
          · {statusLabels[offer.offerStatus]}
        </p>
        {offer.company.status === "BLACKLISTED" && (
          <p className="error">
            This company has been blacklisted. You can decline or withdraw, but not accept or join.
          </p>
        )}
        {offer.statusReason && <p>Withdrawal reason: {offer.statusReason}</p>}
        {status.error && (
          <p role="alert" className="error">
            This status change is unavailable. Reload and try again.
          </p>
        )}
        {status.updated && <p role="status">Offer status updated.</p>}
        {status.multiple && <p role="status">Offer accepted. You now have more than one accepted offer.</p>}
        {accepted && <p>You already have an accepted offer. You can still accept this one.</p>}
        <div className="actions">
          {transitions.map((next) => (
            <form key={next} action={changeCandidateStatus.bind(null, code, next)}>
              <button className="button button-outline">
                {
                  {
                    ACCEPTED: "Accept offer",
                    DECLINED: "Decline offer",
                    JOINED: "Mark as joined",
                    WITHDRAWN: "Withdraw acceptance",
                  }[next]
                }
              </button>
            </form>
          ))}
          <a href={`/api/offers/${code}/document`} className="underline">
            Download PDF
          </a>
          <Link href={`/report?offer=${code}`} className="underline">
            Report this letter
          </Link>
        </div>
      </section>
      <section className="card stack">
        <h2>Offer timeline</h2>
        {events.length ? (
          <ol className="data-list">
            {events.map(({ sequence, action, at, hash, metadata }) => {
              const statusChange =
                metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {};
              const label =
                action === "STATUS_CHANGED" &&
                typeof statusChange.from === "string" &&
                typeof statusChange.to === "string"
                  ? `${statusChange.from.toLowerCase()} → ${statusChange.to.toLowerCase()}`
                  : (eventLabels[action] ?? "Offer event");
              return (
                <li key={sequence}>
                  <strong>{label}</strong>
                  <time dateTime={at.toISOString()}>{at.toISOString().slice(0, 10)}</time>
                  <code className="block break-all muted" title="Ledger hash">
                    {hash}
                  </code>
                </li>
              );
            })}
          </ol>
        ) : (
          <p>No ledger events have been recorded for this offer yet.</p>
        )}
      </section>
    </Workspace>
  );
}
