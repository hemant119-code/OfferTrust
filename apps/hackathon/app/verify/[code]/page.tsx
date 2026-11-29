import Link from "next/link";
import { headers } from "next/headers";
import { BadgeAlert, ShieldCheck } from "lucide-react";
import { offerCodePattern, verifyOffer } from "@/lib/crypto";
import { db } from "@/lib/db";
import { allowRequest } from "@/lib/rate-limit";
import { effectiveVerification, statusLabels } from "@/lib/offer-status";

import { minute } from "@/lib/time";

export const metadata = { title: "Offer verification" };

export default async function VerificationResult({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const source = (await headers()).get("x-vercel-forwarded-for") ?? "local";
  if (!allowRequest(`verify:${source}`, 90, minute)) {
    return (
      <main className="shell section">
        <h1>Too many lookups</h1>
        <p>Try again in a minute.</p>
      </main>
    );
  }
  if (!process.env.DATABASE_URL) {
    return (
      <main className="shell section">
        <h1>Verification is offline</h1>
        <p>Offer lookup will be available when the database is connected.</p>
      </main>
    );
  }
  const offer = offerCodePattern.test(code)
    ? await db.offer.findUnique({
        where: { offerCode: code },
        omit: { documentBytes: true },
        include: {
          company: { select: { brandName: true, publicKey: true, status: true } },
          issuedBy: { select: { name: true } },
          reviewRequest: { select: { status: true } },
        },
      })
    : null;
  const signed =
    offer?.signature &&
    offer.company.publicKey &&
    verifyOffer(offer, offer.signature, offer.company.publicKey);
  const employerConfirmed =
    offer?.source === "UPLOADED_BY_CANDIDATE" && offer.reviewRequest?.status === "CONFIRMED";
  const state = !offer
    ? "Not found"
    : offer.verificationStatus === "REJECTED"
      ? "Rejected"
      : offer.signature && !signed
        ? "Tampered"
        : effectiveVerification(offer) === "EXPIRED"
          ? "Expired"
          : (signed || employerConfirmed) &&
              offer.company.status === "VERIFIED" &&
              offer.verificationStatus === "VERIFIED"
            ? "Verified"
            : "Unverified";
  return (
    <main className="shell section">
      <h1>Offer verification</h1>
      <section className="card stack mt-5">
        <div className="actions">
          {state === "Verified" ? <ShieldCheck aria-hidden /> : <BadgeAlert aria-hidden />}
          <strong>{state}</strong>
        </div>
        {offer && (signed || employerConfirmed) ? (
          <div className="stack">
            <h2>{offer.company.brandName}</h2>
            <p>
              {offer.role} · {offer.offerCode}
            </p>
            {offer.issuedBy && (
              <p>
                Issued by {offer.issuedBy.name} on {offer.createdAt.toISOString().slice(0, 10)}.
              </p>
            )}
            {employerConfirmed && <p>Confirmed by the employer.</p>}
            <p>Offer status: {statusLabels[offer.offerStatus]}</p>
          </div>
        ) : (
          <p>
            {offer ? "This record could not be confirmed as a signed offer." : "No record matches this ID."}
          </p>
        )}
        {offer?.company.status === "BLACKLISTED" && (
          <p className="error">This company has been blacklisted.</p>
        )}
      </section>
      <div className="actions mt-5">
        <Link href="/verify" className="button button-outline">
          Check another offer
        </Link>
        {state !== "Verified" && (
          <Link
            href={offer ? `/report?offer=${offer.offerCode}` : "/report"}
            className="button button-outline"
          >
            Report this offer
          </Link>
        )}
      </div>
    </main>
  );
}
