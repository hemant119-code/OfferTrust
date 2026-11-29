import "server-only";
import { getDocumentProxy, getMeta } from "unpdf";
import { db } from "@/lib/db";
import { sha256, verifyOffer } from "@/lib/crypto";
import { maxLetterBytes } from "@/lib/letter-input";
import { aiIsConfigured, aiRiskSignal, reviewWithAi } from "@/lib/ai";
import { buildAiEvidence, groundCompensation } from "@/lib/ai-evidence";
import { externalSubjects, matchBlacklist, subjectLabels } from "@/lib/investigation-rules";
import {
  extractOfferFields,
  identifyCompany,
  reviewRules,
  summarizeRisk,
  templateSimilarity,
  templateSketch,
  type Signal,
} from "@/lib/fraud-rules";

export class InvalidLetter extends Error {}

/**
 * Extracts up to 35,000 characters from at most 12 pages, with PDF.js eval disabled. Flags a likely edit
 * when an online editor produced the file, it was modified over a day after creation, or it has more than
 * one %%EOF marker (an incremental save).
 */
async function parsePdf(bytes: Buffer) {
  try {
    const document = await getDocumentProxy(new Uint8Array(bytes), {
      isEvalSupported: false,
      maxImageSize: 16_777_216,
      stopAtErrors: true,
    });
    try {
      if (document.numPages > 12) throw new InvalidLetter("Use a PDF with 12 pages or fewer.");
      const pages = [];
      let length = 0;
      for (let index = 1; index <= document.numPages && length < 35_000; index++) {
        const page = await document.getPage(index);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
          .join("");
        pages.push(pageText);
        length += pageText.length;
        page.cleanup();
      }
      const { info } = await getMeta(document);
      const creation = String(info.CreationDate ?? "").match(/D:(\d{4})(\d{2})(\d{2})/);
      const modified = String(info.ModDate ?? "").match(/D:(\d{4})(\d{2})(\d{2})/);
      const day = (match: RegExpMatchArray) =>
        Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      const edited =
        /ilovepdf|smallpdf|sejda|pdfescape|canva|word online/i.test(`${info.Producer} ${info.Creator}`) ||
        Boolean(creation && modified && day(modified) - day(creation) > 86_400_000) ||
        (bytes.toString("latin1").match(/%%EOF/g)?.length ?? 0) > 1;
      return { text: pages.join("\n").slice(0, 35_000).trim(), edited };
    } finally {
      await document.destroy();
    }
  } catch (error) {
    if (error instanceof InvalidLetter) throw error;
    throw new InvalidLetter("This PDF could not be read. Try an unlocked copy with selectable text.");
  }
}

/**
 * Full check of an uploaded letter: local rules, the printed OfferTrust ID against its signed record,
 * duplicate files, known scam templates and the public blacklist, then an optional AI explanation.
 * `owner` (the signed-in candidate) enables duplicate checks and AI prefill. The AI is skipped for
 * platform-signed offers and for the owner's own re-uploads.
 */
export async function analyzeLetter(
  file: FormDataEntryValue | null,
  owner?: { id: string; email: string; name: string },
) {
  if (
    !(file instanceof File) ||
    !file.size ||
    file.size > maxLetterBytes ||
    file.type !== "application/pdf"
  ) {
    throw new InvalidLetter("Choose a PDF no larger than 4 MB.");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-")
    throw new InvalidLetter("The file does not have a valid PDF header.");

  const digest = sha256(bytes);
  const { text, edited } = await parsePdf(bytes);
  if (!text)
    throw new InvalidLetter("This PDF has no selectable text. Upload a text-based copy of the letter.");
  const fields = extractOfferFields(text);
  const [companies, signedOffer, duplicates] = await Promise.all([
    db.company.findMany({
      select: {
        id: true,
        brandName: true,
        legalName: true,
        officialDomains: true,
        status: true,
        neverChargesFees: true,
      },
    }),
    fields.offerCode
      ? db.offer.findUnique({
          where: { offerCode: fields.offerCode },
          omit: { documentBytes: true },
          include: { company: { select: { status: true, publicKey: true } } },
        })
      : null,
    owner
      ? db.offer.findMany({
          where: { documentSha256: digest },
          select: { candidateId: true, candidateEmail: true },
        })
      : [],
  ]);
  const company = identifyCompany(text, companies);
  const sketch = templateSketch(text, [
    company?.brandName ?? "",
    company?.legalName ?? "",
    owner?.name ?? "",
  ]);
  const [roster, verifiedCtc, templates] = await Promise.all([
    company?.status === "VERIFIED" && fields.emails.length
      ? db.user.findMany({
          where: { companyId: company.id, role: "HR", isBlacklisted: false, email: { in: fields.emails } },
          select: { email: true },
        })
      : [],
    fields.role
      ? db.offer.findMany({
          where: {
            role: { equals: fields.role, mode: "insensitive" },
            verificationStatus: "VERIFIED",
            ctc: { gt: 0 },
          },
          orderBy: { ctc: "asc" },
          select: { ctc: true },
          take: 201,
        })
      : [],
    sketch.length
      ? db.offer.findMany({
          where: {
            source: "UPLOADED_BY_CANDIDATE",
            documentSketch: { isEmpty: false },
            ...(owner
              ? { OR: [{ verificationStatus: "REJECTED" }, { fraudCase: { isNot: null } }] }
              : { verificationStatus: "REJECTED" }),
          },
          select: { companyId: true, verificationStatus: true, documentSketch: true },
          orderBy: { createdAt: "desc" },
          take: 250,
        })
      : [],
  ]);
  const signals = reviewRules({
    text,
    fields,
    company,
    edited,
    medianCtc: verifiedCtc[Math.floor(verifiedCtc.length / 2)]?.ctc,
    hrEmails: roster.map(({ email }) => email),
    blacklistedDomains: companies
      .filter(({ status }) => status === "BLACKLISTED")
      .flatMap(({ officialDomains }) => officialDomains),
  });
  let record:
    { code: string; status: "Verified" | "Tampered" | "Expired" | "Rejected" | "Unverified" } | undefined;
  if (fields.offerCode) {
    const valid =
      signedOffer?.signature &&
      signedOffer.company.publicKey &&
      signedOffer.documentSha256 === digest &&
      verifyOffer(signedOffer, signedOffer.signature, signedOffer.company.publicKey);
    if (signedOffer && valid) {
      const expired = signedOffer.offerStatus === "OFFERED" && signedOffer.expiresAt <= new Date();
      record = {
        code: signedOffer.offerCode,
        status:
          signedOffer.verificationStatus === "REJECTED"
            ? "Rejected"
            : expired || signedOffer.verificationStatus === "EXPIRED"
              ? "Expired"
              : signedOffer.company.status === "VERIFIED" && signedOffer.verificationStatus === "VERIFIED"
                ? "Verified"
                : "Unverified",
      };
    } else if (!signedOffer || signedOffer.signature) {
      record = { code: fields.offerCode, status: signedOffer ? "Tampered" : "Unverified" };
      signals.push({
        code: "SIGNATURE_MISMATCH",
        severity: "CRITICAL",
        points: 70,
        message: signedOffer
          ? "The PDF digest or signature differs from the signed offer record."
          : "The printed OfferTrust ID has no signed platform record.",
      });
    }
  }
  const recognizedOther = owner && signedOffer?.signature && signedOffer.candidateEmail !== owner.email;
  if (recognizedOther)
    signals.push({
      code: "OFFER_ID_OTHER_CANDIDATE",
      severity: "CRITICAL",
      points: 60,
      message: "This signed offer ID is assigned to a different candidate.",
    });
  const sameOwnerDocument = owner && duplicates.some((offer) => offer.candidateId === owner.id);
  if (
    owner &&
    duplicates.some((offer) => offer.candidateId !== owner.id && offer.candidateEmail !== owner.email)
  ) {
    signals.push({
      code: "DUPLICATE_FILE",
      severity: "HIGH",
      points: 30,
      message: "This file is already associated with another candidate.",
    });
  }
  // About 85% of MinHash slots agreeing means near-identical wording.
  const matches = templates.filter((other) => templateSimilarity(sketch, other.documentSketch) >= 0.85);
  if (matches.some((other) => other.verificationStatus === "REJECTED")) {
    signals.push({
      code: "KNOWN_SCAM_TEMPLATE",
      severity: "CRITICAL",
      points: 55,
      message: "The wording closely resembles a letter previously rejected by its named company.",
    });
  }
  if (company && matches.some((other) => other.companyId !== company.id)) {
    signals.push({
      code: "TEMPLATE_REUSED_ACROSS_COMPANIES",
      severity: "CRITICAL",
      points: 50,
      message: "A nearly identical letter template appears under a different company name.",
    });
  }
  const listed = matchBlacklist(
    { text, emails: fields.emails, digest },
    await db.blacklistEntry.findMany({
      where: { status: "ACTIVE", subjectType: { in: [...externalSubjects] } },
      select: { subjectType: true, subjectRef: true },
      take: 5_000,
    }),
  );
  if (listed.length) {
    const kinds = [
      ...new Set(listed.map(({ subjectType }) => subjectLabels[subjectType].toLowerCase())),
    ].join(", ");
    signals.push({
      code: "BLACKLIST_MATCH",
      severity: "CRITICAL",
      points: 60,
      message: `The letter contains a ${kinds} on the OfferTrust public blacklist.`,
    });
  }
  let suggestedCompanyId: string | undefined;
  let aiPrefill = false;
  if (!sameOwnerDocument && !signedOffer?.signature && aiIsConfigured()) {
    const domains = new Set(fields.emails.map((email) => email.split("@")[1]));
    const possibleCompanies =
      owner && !company
        ? companies.filter(
            (candidate) =>
              candidate.status === "VERIFIED" &&
              candidate.officialDomains.some((domain) => domains.has(domain)),
          )
        : [];
    const singleCompany = possibleCompanies.length === 1 ? possibleCompanies[0] : undefined;
    const evidence = buildAiEvidence({
      signals,
      privatePreview: owner ? { text, employerOptionCount: singleCompany ? 1 : 0 } : undefined,
    });
    const review = await reviewWithAi(evidence);
    if (review) {
      signals.push(aiRiskSignal(review));
      if (owner) {
        const compensation = groundCompensation(
          {
            ctc: fields.ctc,
            fixed: fields.fixed,
            variable: fields.variable,
          },
          review.compensation,
          evidence.compensation,
        );
        Object.assign(fields, compensation.fields);
        if (review.employerOption === 1 && singleCompany) suggestedCompanyId = singleCompany.id;
        aiPrefill = Boolean(compensation.changed.length || suggestedCompanyId);
      }
    }
  }
  return {
    bytes,
    digest,
    sketch,
    fields,
    company,
    suggestedCompanyId,
    aiPrefill,
    record,
    sameOwnerDocument: Boolean(sameOwnerDocument),
    signedForOwner: Boolean(
      owner &&
      signedOffer?.signature &&
      signedOffer.documentSha256 === digest &&
      signedOffer.candidateEmail === owner.email,
    ),
    ...summarizeRisk(signals satisfies Signal[]),
  };
}
