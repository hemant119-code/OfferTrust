"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { submitReport, type ReportState } from "./actions";

const subjects = [
  ["DOMAIN", "Email or web domain", "acme-careers.co"],
  ["EMAIL", "Email address", "hr.desk@example.com"],
  ["PHONE", "Phone number", "+91 98765 43210"],
  ["UPI", "UPI ID", "payments@ybl"],
  ["COMPANY", "Company on OfferTrust", ""],
  ["RECRUITER", "Recruiter on OfferTrust", "recruiter@company.com"],
  ["CANDIDATE", "Candidate on OfferTrust", "CAND-XXXXX or email"],
  ["DOCUMENT", "Offer letter on OfferTrust", ""],
] as const;

export function ReportForm({
  companies,
  signedIn,
  defaults,
}: {
  companies: { id: string; brandName: string }[];
  signedIn: boolean;
  defaults: { subjectType: string; identifier: string; offerCode: string };
}) {
  const [state, action, pending] = useActionState(submitReport, {} as ReportState);
  const [subjectType, setSubjectType] = useState(defaults.subjectType);
  const subject = subjects.find(([value]) => value === subjectType) ?? subjects[0];

  if (state.filed) {
    return (
      <section className="card stack" role="status">
        <h2>Report received</h2>
        <p>
          {state.filed.grouped
            ? "Other reports already name this identifier. Yours was added to the same case."
            : "A new case was opened. A platform admin will review it."}
        </p>
        <p>Nothing is published until two admins confirm a blacklist decision.</p>
        <div className="actions">
          {state.filed.signedIn && (
            <Link href="/cases" className="button">
              Track my reports
            </Link>
          )}
          <Link href="/blacklist" className="button button-outline">
            View the public blacklist
          </Link>
        </div>
      </section>
    );
  }
  return (
    <form action={action} className="card stack">
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      <div className="step-grid">
        <label>
          What are you reporting?
          <select
            name="subjectType"
            value={subjectType}
            onChange={(event) => setSubjectType(event.target.value)}
          >
            {subjects.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {subjectType === "COMPANY" ? (
          <label>
            Company
            <select name="companyId" required defaultValue="">
              <option value="">Choose a company</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.brandName}
                </option>
              ))}
            </select>
          </label>
        ) : (
          subjectType !== "DOCUMENT" && (
            <label>
              {subject[1]}
              <input
                name="identifier"
                required
                maxLength={254}
                placeholder={subject[2]}
                defaultValue={defaults.identifier}
              />
            </label>
          )
        )}
        <label>
          Category
          <select name="category" defaultValue="FEE_DEMAND">
            <option value="FEE_DEMAND">Asked for a fee or deposit</option>
            <option value="IMPERSONATION">Impersonated an employer</option>
            <option value="FORGED_LETTER">Forged or altered letter</option>
            <option value="FAKE_RECRUITER">Fake recruiter</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label>
          OfferTrust ID {subjectType === "DOCUMENT" ? "" : "(optional evidence)"}
          <input
            name="offerCode"
            maxLength={20}
            placeholder="OT-2026-XXXXXX"
            defaultValue={defaults.offerCode}
            required={subjectType === "DOCUMENT"}
          />
        </label>
      </div>
      <label>
        What happened?
        <textarea
          name="description"
          required
          minLength={20}
          maxLength={2000}
          rows={5}
          placeholder="Who contacted you, what they asked for, and when. Do not include passwords or bank PINs."
        />
      </label>
      {!signedIn && (
        <label>
          Your email (kept private, used only by investigators)
          <input name="reporterEmail" type="email" required maxLength={254} />
        </label>
      )}
      <ActionButton
        pending={pending}
        failed={Boolean(state.error)}
        pendingLabel="Submitting"
        successLabel="Submitted"
      >
        Submit report
      </ActionButton>
    </form>
  );
}
