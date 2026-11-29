import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import Link from "next/link";

export default async function Candidate() {
  const user = await requireUser("CANDIDATE");
  const profile = await db.candidateProfile.findUnique({
    where: { userId: user.id },
    select: { candidateCode: true, user: { select: { institution: { select: { name: true } } } } },
  });
  const offers = await db.offer.findMany({
    where: { candidateId: user.id },
    select: {
      offerCode: true, role: true, ctc: true, fixed: true, variable: true,
      offerStatus: true, verificationStatus: true, expiresAt: true,
      company: { select: { brandName: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  return (
    <Workspace user={user} title="Candidate workspace">
      <section className="card"><h2>Your profile</h2>
        <p className="mt-3">{profile?.user.institution?.name ?? "No institution selected"}</p>
        {profile && <p>OfferTrust ID <strong>{profile.candidateCode}</strong></p>}
      </section>
      <section className="card stack">
        <h2>My offers</h2>
        {offers.length ? <ul className="data-list">{offers.map((offer) => (
          <li key={offer.offerCode}>
            <strong>{offer.role} · {offer.company.brandName}</strong>
            <p>{money.format(offer.ctc)} CTC · {money.format(offer.fixed)} fixed · {money.format(offer.variable)} variable</p>
            <p>{offer.offerStatus === "OFFERED" && offer.expiresAt <= new Date() ? "Expired" :
              offer.verificationStatus.toLowerCase().replaceAll("_", " ")} · {offer.offerStatus.toLowerCase()}</p>
            <div className="actions mt-2">
              <Link className="underline" href={`/verify/${offer.offerCode}`}>Verify {offer.offerCode}</Link>
              <a className="underline" href={`/api/offers/${offer.offerCode}/document`}>Download PDF</a>
            </div>
          </li>
        ))}</ul> : <p>Signed offers sent to your account will appear here.</p>}
      </section>
    </Workspace>
  );
}
