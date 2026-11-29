import "server-only";
import { getDocumentProxy, getMeta } from "unpdf";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { maxLetterBytes } from "@/lib/letter-input";
import { checkSignedRecord, ownershipSignals, templateSignals } from "@/lib/letter-signals";
import { day } from "@/lib/time";
import { aiIsConfigured, aiRiskSignal, reviewWithAi } from "@/lib/ai";
import { buildAiEvidence, groundCompensation } from "@/lib/ai-evidence";
import {
  externalSubjects,
  letterIdentifiers,
  matchBlacklist,
  subjectLabels,
} from "@/lib/investigation-rules";
import { roleBenchmark } from "@/lib/contributions";
import {
  extractOfferFields,
  identifyCompany,
  reviewRules,
  summarizeRisk,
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
      const toTime = (match: RegExpMatchArray) =>
        Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      const edited =
        /ilovepdf|smallpdf|sejda|pdfescape|canva|word online/i.test(`${info.Producer} ${info.Creator}`) ||
        Boolean(creation && modified && toTime(modified) - toTime(creation) > day) ||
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

type Owner = { id: string; email: string; name: string };
type CompanyRow = Awaited<ReturnType<typeof loadCompanies>>[number];
type OfferFields = ReturnType<typeof extractOfferFields>;

/** Checks size, MIME type and the `%PDF-` magic bytes before any parsing happens. */
async function readPdfUpload(file: FormDataEntryValue | null) {
  if (
    !(file instanceof File) ||
    !file.size ||
    file.size > maxLetterBytes ||
    file.type !== "application/pdf"
  ) {
    throw new InvalidLetter("Choose a PDF no larger than 4 MB.");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new InvalidLetter("The file does not have a valid PDF header.");
  }
  return bytes;
}

function loadCompanies() {
  return db.company.findMany({
    select: {
      id: true,
      brandName: true,
      legalName: true,
      officialDomains: true,
      status: true,
      neverChargesFees: true,
    },
  });
}

function loadSignedOffer(offerCode: string) {
  return db.offer.findUnique({
    where: { offerCode },
    omit: { documentBytes: true },
    include: { company: { select: { status: true, publicKey: true } } },
  });
}

/** Recruiters on the claimed company's roster whose emails appear in the letter. */
function loadRoster(company: CompanyRow | undefined, emails: string[]) {
  if (company?.status !== "VERIFIED" || !emails.length) return Promise.resolve([]);
  return db.user.findMany({
    where: { companyId: company.id, role: "HR", isBlacklisted: false, email: { in: emails } },
    select: { email: true },
  });
}

/**
 * Template sketches of letters already known to be bad. Public checks compare only against rejected
 * letters; a signed-in candidate's upload is also compared against letters with an open fraud case.
 */
function loadScamTemplates(sketch: number[], owner: Owner | undefined) {
  if (!sketch.length) return Promise.resolve([]);
  return db.offer.findMany({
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
  });
}

/**
 * Any domain, email, phone, UPI ID or document hash in the letter that is on the active public blacklist.
 * Looks up only the letter's own identifiers by exact value, through the (subjectType, subjectRef, status)
 * index, so the work per check does not grow with the list and no listed entry is ever cut off by a cap.
 */
async function blacklistSignals(text: string, emails: string[], digest: string): Promise<Signal[]> {
  const identifiers = letterIdentifiers({ text, emails, digest });
  const entries = await db.blacklistEntry.findMany({
    where: {
      status: "ACTIVE",
      OR: Object.entries(identifiers)
        .filter(([, refs]) => refs.length)
        .map(([subjectType, refs]) => ({
          subjectType: subjectType as (typeof externalSubjects)[number],
          subjectRef: { in: refs },
        })),
    },
    select: { subjectType: true, subjectRef: true },
  });
  const listed = matchBlacklist({ text, emails, digest }, entries);
  if (!listed.length) return [];
  const kinds = [...new Set(listed.map(({ subjectType }) => subjectLabels[subjectType].toLowerCase()))].join(
    ", ",
  );
  return [
    {
      code: "BLACKLIST_MATCH",
      severity: "CRITICAL",
      points: 60,
      message: `The letter contains a ${kinds} on the OfferTrust public blacklist.`,
    },
  ];
}

/**
 * Optional AI step. Adds an advisory signal and, for a signed-in candidate, may fill empty pay fields and
 * suggest an employer, but only from amounts found locally and only when one employer's domain matches.
 * Mutates `fields` and `signals` in place and returns what it prefilled.
 */
async function applyAiReview(input: {
  text: string;
  fields: OfferFields;
  signals: Signal[];
  company: CompanyRow | undefined;
  companies: CompanyRow[];
  owner: Owner | undefined;
}) {
  const { text, fields, signals, company, companies, owner } = input;
  const domains = new Set(fields.emails.map((email) => email.split("@")[1]));
  const possibleCompanies =
    owner && !company
      ? companies.filter(
          (other) =>
            other.status === "VERIFIED" && other.officialDomains.some((domain) => domains.has(domain)),
        )
      : [];
  const singleCompany = possibleCompanies.length === 1 ? possibleCompanies[0] : undefined;
  const evidence = buildAiEvidence({
    signals,
    privatePreview: owner ? { text, employerOptionCount: singleCompany ? 1 : 0 } : undefined,
  });
  const review = await reviewWithAi(evidence);
  if (!review) return { suggestedCompanyId: undefined, aiPrefill: false };
  signals.push(aiRiskSignal(review));
  if (!owner) return { suggestedCompanyId: undefined, aiPrefill: false };
  const compensation = groundCompensation(
    { ctc: fields.ctc, fixed: fields.fixed, variable: fields.variable },
    review.compensation,
    evidence.compensation,
  );
  Object.assign(fields, compensation.fields);
  const suggestedCompanyId = review.employerOption === 1 && singleCompany ? singleCompany.id : undefined;
  return { suggestedCompanyId, aiPrefill: Boolean(compensation.changed.length || suggestedCompanyId) };
}

/**
 * Full check of an uploaded letter: local rules, the printed OfferTrust ID against its signed record,
 * duplicate files, known scam templates and the public blacklist, then an optional AI explanation.
 * `owner` (the signed-in candidate) enables duplicate checks and AI prefill. The AI is skipped for
 * platform-signed offers and for the owner's own re-uploads.
 */
export async function analyzeLetter(file: FormDataEntryValue | null, owner?: Owner) {
  const bytes = await readPdfUpload(file);
  const digest = sha256(bytes);
  const { text, edited } = await parsePdf(bytes);
  if (!text)
    throw new InvalidLetter("This PDF has no selectable text. Upload a text-based copy of the letter.");
  const fields = extractOfferFields(text);

  const [companies, signedOffer, duplicates] = await Promise.all([
    loadCompanies(),
    fields.offerCode ? loadSignedOffer(fields.offerCode) : null,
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
  const [roster, benchmark, templates] = await Promise.all([
    loadRoster(company, fields.emails),
    // Only the published, opted-in, k-anonymous median may influence a (possibly public) result.
    roleBenchmark(fields.role),
    loadScamTemplates(sketch, owner),
  ]);

  const signals = reviewRules({
    text,
    fields,
    company,
    edited,
    medianCtc: benchmark,
    hrEmails: roster.map(({ email }) => email),
    blacklistedDomains: companies
      .filter(({ status }) => status === "BLACKLISTED")
      .flatMap(({ officialDomains }) => officialDomains),
  });
  const signed = checkSignedRecord(fields.offerCode, signedOffer, digest);
  signals.push(
    ...signed.signals,
    ...ownershipSignals(owner, signedOffer, duplicates),
    ...templateSignals(sketch, templates, company),
    ...(await blacklistSignals(text, fields.emails, digest)),
  );

  const sameOwnerDocument = Boolean(owner && duplicates.some((other) => other.candidateId === owner.id));
  const ai =
    !sameOwnerDocument && !signedOffer?.signature && aiIsConfigured()
      ? await applyAiReview({ text, fields, signals, company, companies, owner })
      : { suggestedCompanyId: undefined, aiPrefill: false };

  return {
    bytes,
    digest,
    sketch,
    fields,
    company,
    ...ai,
    record: signed.record,
    sameOwnerDocument,
    signedForOwner: Boolean(
      owner &&
      signedOffer?.signature &&
      signedOffer.documentSha256 === digest &&
      signedOffer.candidateEmail === owner.email,
    ),
    ...summarizeRisk(signals),
  };
}
