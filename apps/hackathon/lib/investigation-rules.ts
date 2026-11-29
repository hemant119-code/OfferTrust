import type { InvestigationStatus, ReportSubject } from "@prisma/client";

/** Days a reported account holder has to reply before the case can be decided without them. */
export const responseWindowDays = 7;
/** Admin approvals needed before a case results in a blacklist entry. */
export const requiredApprovals = 2;
/** A blacklist entry is due for review this many days after it is created. */
export const reviewAfterDays = 365;

/** Subjects that have an OfferTrust account and therefore a right of reply. */
export const platformSubjects = new Set<ReportSubject>(["COMPANY", "RECRUITER", "CANDIDATE"]);
export const externalSubjects = [
  "DOMAIN",
  "EMAIL",
  "PHONE",
  "UPI",
  "DOCUMENT",
] as const satisfies ReportSubject[];
export const openStatuses = [
  "SUBMITTED",
  "UNDER_INVESTIGATION",
  "AWAITING_RESPONSE",
] as const satisfies InvestigationStatus[];

export const subjectLabels: Record<ReportSubject, string> = {
  COMPANY: "Company",
  RECRUITER: "Recruiter",
  CANDIDATE: "Candidate",
  DOMAIN: "Email or web domain",
  EMAIL: "Email address",
  PHONE: "Phone number",
  UPI: "UPI ID",
  DOCUMENT: "Offer letter document",
};
export const categoryLabels = {
  FEE_DEMAND: "Asked for a fee or deposit",
  IMPERSONATION: "Impersonated an employer",
  FORGED_LETTER: "Forged or altered letter",
  FAKE_RECRUITER: "Fake recruiter",
  OTHER: "Other",
} as const;
export const caseStatusLabels: Record<InvestigationStatus, string> = {
  SUBMITTED: "Submitted",
  UNDER_INVESTIGATION: "Under investigation",
  AWAITING_RESPONSE: "Awaiting response",
  BLACKLISTED: "Blacklisted",
  DISMISSED: "Dismissed",
};

// A hostname of 4-253 characters with at least one dot and DNS-valid labels of up to 63 characters.
const domainPattern =
  /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const emailPattern = /^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/;
const upiPattern = /^[a-z0-9._-]{2,64}@[a-z]{2,32}$/;

/**
 * Returns the canonical form used for grouping reports and matching letters, or null when invalid.
 * Domains drop any scheme, mailbox, path, port and "www."; phones keep the last 10 digits so +91 forms match.
 */
export function normalizeIdentifier(type: (typeof externalSubjects)[number], raw: string) {
  const value = raw.trim().toLowerCase();
  switch (type) {
    case "DOMAIN": {
      const domain = value
        .replace(/^[a-z]+:\/\//, "")
        .replace(/^[^@/]*@/, "")
        .split(/[/?#:]/)[0]
        .replace(/^www\./, "");
      return domainPattern.test(domain) ? domain : null;
    }
    case "EMAIL":
      return emailPattern.test(value) && value.length <= 254 ? value : null;
    case "PHONE": {
      const digits = value.replace(/\D/g, "");
      return digits.length >= 10 && digits.length <= 13 ? digits.slice(-10) : null;
    }
    case "UPI":
      return upiPattern.test(value) ? value : null;
    case "DOCUMENT":
      return /^[a-f0-9]{64}$/.test(value) ? value : null;
  }
}

function maskLocal(address: string) {
  const [local, domain] = address.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

/** Public label: personal identifiers are masked, organizations and domains are shown as-is. */
export function publicLabel(type: ReportSubject, label: string) {
  switch (type) {
    case "EMAIL":
    case "UPI":
    case "RECRUITER":
    case "CANDIDATE":
      return label.includes("@") ? maskLocal(label) : `${label.slice(0, 1)}***`;
    case "PHONE":
      return `******${label.slice(-4)}`;
    case "DOCUMENT":
      return `Document ${label.slice(0, 12)}…`;
    default:
      return label;
  }
}

/** Finds active external blacklist entries referenced by an uploaded letter. */
export function matchBlacklist(
  input: { text: string; emails: string[]; digest: string },
  entries: { subjectType: ReportSubject; subjectRef: string }[],
) {
  const text = input.text.toLowerCase();
  const compactDigits = text.replace(/[\s().-]/g, "");
  const domains = new Set(input.emails.map((email) => email.split("@")[1]));
  return entries.filter(({ subjectType, subjectRef }) => {
    switch (subjectType) {
      case "DOMAIN":
        // The domain as a standalone host (optionally with www.), not as the tail of a longer domain.
        return (
          domains.has(subjectRef) ||
          new RegExp(`(?:^|[^a-z0-9.-])(?:www\\.)?${subjectRef.replaceAll(".", "\\.")}(?![a-z0-9-])`).test(
            text,
          )
        );
      case "EMAIL":
        return input.emails.includes(subjectRef);
      case "PHONE":
        return compactDigits.includes(subjectRef);
      case "UPI":
        return text.includes(subjectRef);
      case "DOCUMENT":
        return input.digest === subjectRef;
      default:
        return false;
    }
  });
}

export type CaseState = {
  status: InvestigationStatus;
  subjectType: ReportSubject;
  responseDueAt: Date | null;
  responseSkipReason: string | null;
  responseCount: number;
  approverIds: string[];
  reporterIds: string[];
};

/**
 * A case can be decided once the reported account has replied or its response window has closed.
 * External identifiers have no one to reply, so they are ready once an admin records why no reply was sought.
 */
export function decisionReady(state: CaseState, now = new Date()) {
  if (state.status === "AWAITING_RESPONSE") {
    return state.responseCount > 0 || Boolean(state.responseDueAt && state.responseDueAt <= now);
  }
  return (
    state.status === "UNDER_INVESTIGATION" &&
    !platformSubjects.has(state.subjectType) &&
    Boolean(state.responseSkipReason)
  );
}

/**
 * The investigation state machine. Server actions re-check these against fresh rows inside a transaction.
 * An admin may approve a ready case once, and never a case they reported themselves.
 */
export function caseActions(state: CaseState, adminId: string, now = new Date()) {
  const platform = platformSubjects.has(state.subjectType);
  const open = state.status === "UNDER_INVESTIGATION" || state.status === "AWAITING_RESPONSE";
  return {
    start: state.status === "SUBMITTED",
    requestResponse: state.status === "UNDER_INVESTIGATION" && platform,
    skipResponse: state.status === "UNDER_INVESTIGATION" && !platform && !state.responseSkipReason,
    closeWindow:
      state.status === "AWAITING_RESPONSE" &&
      !state.responseCount &&
      Boolean(state.responseDueAt && state.responseDueAt > now),
    dismiss: open,
    approve:
      open &&
      decisionReady(state, now) &&
      !state.approverIds.includes(adminId) &&
      !state.reporterIds.includes(adminId),
  };
}

export function canRespond(state: Pick<CaseState, "status" | "responseDueAt">, now = new Date()) {
  return state.status === "AWAITING_RESPONSE" && Boolean(state.responseDueAt && state.responseDueAt > now);
}

/** Whether the signed-in user is the reported party (or an admin of the reported company). */
export function isSubject(
  user: { id: string; role: string; companyId: string | null },
  subject: { subjectType: ReportSubject; subjectRef: string },
) {
  if (subject.subjectType === "COMPANY")
    return user.role === "COMPANY_ADMIN" && user.companyId === subject.subjectRef;
  return (
    (subject.subjectType === "RECRUITER" || subject.subjectType === "CANDIDATE") &&
    user.id === subject.subjectRef
  );
}
