"use client";

import { BadgeCheck, ShieldAlert, ShieldQuestion } from "lucide-react";
import Link from "next/link";

export type Company = {
  id: string; name: string; tier: string; website: string; careers: string | null; never_charges_fees: boolean;
  domains: string[]; recruiters: {name:string; title:string; email:string}[]; offers: number;
};

const statuses: Record<string, [string, string, string]> = {
  VERIFIED: ["Verified", "valid", "This OfferSeal matches the company’s signature."],
  TAMPERED: ["Document changed", "risk", "The uploaded bytes differ from the version the company signed."],
  REVOKED: ["Revoked", "risk", "This offer or its signing key was revoked."],
  EXPIRED: ["Expired", "caution", "The response deadline for this offer has passed."],
  INACTIVE: ["Inactive", "caution", "This offer’s recorded status is inactive."],
  INVALID_SEAL: ["Invalid seal", "risk", "The issuer signature could not be validated."],
  LOW_RISK: ["No match · Low risk", "caution", "The checker found few risk signals. Confirm the offer with the employer."],
  SUSPICIOUS: ["Suspicious", "caution", "Review the signals and contact the employer through its official channels."],
  HIGH_RISK: ["High risk", "risk", "The checker found significant risk signals. Contact the company through a verified channel."],
  KNOWN_FAKE: ["Known fake", "risk", "The file matches a confirmed fake in the registry."],
};

export function Verdict({status, documentChecked = false}: {status:string; documentChecked?:boolean}) {
  const [label, color, copy] = statuses[status] ?? [status, "", "Check the result details."];
  const Icon = color === "valid" ? BadgeCheck : color === "risk" ? ShieldAlert : ShieldQuestion;
  return <><span className={"tag " + color}><Icon size={17}/>{label}</span>
    <p className="muted">{documentChecked && status === "VERIFIED" ? "The uploaded document matches the version the company signed." : copy}</p></>;
}

export function Channels({company}: {company:Company}) {
  return <div className="stack">
    <div><h2>Official channels</h2><p className="muted"><Link className="text-link" href={"/registry/" + company.id}>{company.name}</Link> · {company.tier}</p></div>
    <p>{company.domains.join(", ")}</p>
    {company.careers && <a className="text-link" href={company.careers} rel="noreferrer">Official careers site</a>}
    {company.never_charges_fees && <p>This company declares that it never charges candidates fees.</p>}
    {!!company.recruiters.length && <ul>{company.recruiters.map(recruiter => <li key={recruiter.email + recruiter.name}>{recruiter.name} · {recruiter.title} · {recruiter.email}</li>)}</ul>}
  </div>;
}

export function NextSteps() {
  return <div className="panel pad stack">
    <h2>What to do next</h2>
    <p className="muted">Verify contact details through the company’s official site. Never pay a fee to secure a job offer.</p>
    <div className="toolbar">
      <Link className="button secondary" href="/report">Report a scam</Link>
      <a className="text-link" href="https://cybercrime.gov.in/" rel="noreferrer">India cybercrime portal · 1930</a>
      <a className="text-link" href="https://reportfraud.ftc.gov/" rel="noreferrer">US FTC fraud report</a>
    </div>
  </div>;
}
