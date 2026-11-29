import { requireUser } from "@/lib/access";
import { decryptBytes, offerCodePattern } from "@/lib/crypto";
import { db } from "@/lib/db";
import { canReadOfferDocument } from "@/lib/offer-access";
import { activeOfferFilter } from "@/lib/consent";
import { verifiedRecruiter } from "@/lib/recruiter-access";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const user = await requireUser();
  const { code } = await params;
  if (!offerCodePattern.test(code)) return new Response(null, { status: 404 });
  const offer = await db.offer.findUnique({
    where: { offerCode: code },
    select: {
      id: true,
      companyId: true,
      candidateId: true,
      source: true,
      company: { select: { status: true, officialDomains: true } },
    },
  });
  if (!offer) return new Response(null, { status: 404 });
  const direct = canReadOfferDocument(user, offer);
  if (
    direct &&
    offer.source === "UPLOADED_BY_CANDIDATE" &&
    (user.role === "HR" || user.role === "COMPANY_ADMIN") &&
    (offer.company.status !== "VERIFIED" || !offer.company.officialDomains.includes(user.email.split("@")[1]))
  ) {
    return new Response(null, { status: 404 });
  }
  if (
    !direct &&
    (!offer.candidateId || !user.companyId || user.role !== "HR" || !(await verifiedRecruiter(db, user)))
  ) {
    return new Response(null, { status: 404 });
  }
  const now = new Date();
  const record = direct
    ? await db.offer.findUnique({
        where: { id: offer.id },
        select: { documentBytes: true },
      })
    : await db.offer.findFirst({
        where: {
          id: offer.id,
          ...activeOfferFilter(now),
          candidate: {
            consentGrants: {
              some: {
                companyId: user.companyId!,
                scope: "FULL",
                revokedAt: null,
                expiresAt: { gt: now },
                OR: [{ offerIds: { isEmpty: true } }, { offerIds: { has: offer.id } }],
              },
            },
          },
        },
        select: { documentBytes: true },
      });
  if (!record?.documentBytes) return new Response(null, { status: 404 });
  const bytes = decryptBytes(record.documentBytes, `offer:${code}`);
  if (!direct && offer.candidateId && user.companyId) {
    await db.dataAccessLog.create({
      data: {
        viewerId: user.id,
        candidateId: offer.candidateId,
        companyId: user.companyId,
        offerId: offer.id,
        scope: "FULL",
      },
    });
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${code}.pdf"`,
    },
  });
}
