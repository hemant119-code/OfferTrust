import { requireUser } from "@/lib/access";
import { decryptBytes, offerCodePattern } from "@/lib/crypto";
import { db } from "@/lib/db";
import { canReadOfferDocument } from "@/lib/offer-access";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const user = await requireUser();
  const { code } = await params;
  if (!offerCodePattern.test(code)) return new Response(null, { status: 404 });
  const offer = await db.offer.findUnique({
    where: { offerCode: code },
    select: {
      companyId: true, candidateId: true, documentBytes: true, source: true,
      company: { select: { status: true, officialDomains: true } },
    },
  });
  if (!offer?.documentBytes || !canReadOfferDocument(user, offer)) return new Response(null, { status: 404 });
  if (offer.source === "UPLOADED_BY_CANDIDATE" && (user.role === "HR" || user.role === "COMPANY_ADMIN") &&
    (offer.company.status !== "VERIFIED" || !offer.company.officialDomains.includes(user.email.split("@")[1]))) {
    return new Response(null, { status: 404 });
  }
  return new Response(new Uint8Array(decryptBytes(offer.documentBytes, `offer:${code}`)), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${code}.pdf"`,
    },
  });
}
