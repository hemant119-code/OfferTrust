"use client";

import { useActionState, useEffect, useRef } from "react";
import Link from "next/link";
import { RiskSummary } from "@/components/risk-summary";
import { previewLetter, submitLetter, type LetterPreview } from "./actions";

function ConfirmLetter({
  preview,
  companies,
}: {
  preview: LetterPreview & { token: string; fields: NonNullable<LetterPreview["fields"]> };
  companies: { id: string; brandName: string; status: string }[];
}) {
  const [state, action, pending] = useActionState(submitLetter, {});
  const { fields } = preview;
  const heading = useRef<HTMLHeadingElement>(null);
  // The upload button disappears behind the new section, so move focus to its heading. Screen readers then
  // announce the result, and keyboard users continue from the review form instead of the page top.
  // `key={token}` remounts this component for each preview, so this runs once per analysis.
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="card stack" aria-labelledby="review-heading">
      <h2 id="review-heading" ref={heading} tabIndex={-1}>
        Review extracted details
      </h2>
      {preview.risk && <RiskSummary {...preview.risk} />}
      {preview.aiPrefill && (
        <p>
          AI suggested some compensation fields or the employer selection. Check those details against the
          letter.
        </p>
      )}
      <p>
        Check these details against your letter. Submitting shares the PDF with the selected employer’s
        verified recruiters for review.
      </p>
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      <form action={action} className="stack">
        <input name="token" type="hidden" value={preview.token} />
        <div className="step-grid">
          <label>
            Claimed company
            <select name="companyId" defaultValue={preview.companyId ?? ""} required>
              <option value="">Choose a company</option>
              {companies.map((company) => (
                <option value={company.id} key={company.id}>
                  {company.brandName}
                  {company.status === "VERIFIED" ? "" : " (unverified)"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Role <input name="role" defaultValue={fields.role} maxLength={100} required />
          </label>
          <label>
            Location <input name="location" defaultValue={fields.location} maxLength={85} required />
          </label>
          <label>
            Annual CTC (INR){" "}
            <input name="ctc" type="number" min={0} defaultValue={fields.ctc ?? undefined} required />
          </label>
          <label>
            Fixed (INR){" "}
            <input name="fixed" type="number" min={0} defaultValue={fields.fixed ?? undefined} required />
          </label>
          <label>
            Variable (INR){" "}
            <input
              name="variable"
              type="number"
              min={0}
              defaultValue={fields.variable ?? undefined}
              required
            />
          </label>
          <label>
            Offer expiry <input name="expiresAt" type="date" defaultValue={fields.expiresAt} required />
          </label>
          <label>
            Joining date <input name="joiningDate" type="date" defaultValue={fields.joiningDate} required />
          </label>
        </div>
        <button className="button justify-self-start" disabled={pending}>
          {pending ? "Submitting…" : "Submit for verification"}
        </button>
      </form>
    </section>
  );
}

export function UploadForm({
  companies,
}: {
  companies: { id: string; brandName: string; status: string }[];
}) {
  const [state, action, pending] = useActionState(previewLetter, {});
  return (
    <>
      <form className="card stack" action={action}>
        <label>
          Offer letter PDF <input name="letter" type="file" accept="application/pdf,.pdf" required />
        </label>
        <small>Text-based PDFs up to 4 MB. The preview is available for 30 minutes.</small>
        <button className="button justify-self-start" disabled={pending}>
          {pending ? "Analyzing PDF…" : "Analyze letter"}
        </button>
        {state.error && (
          <p className="error" role="alert">
            {state.error}
          </p>
        )}
        {state.existingCode && (
          <Link href="/candidate" className="underline">
            Go to My offers
          </Link>
        )}
      </form>
      {state.token && state.fields && (
        <ConfirmLetter
          key={state.token}
          preview={{ ...state, token: state.token, fields: state.fields }}
          companies={companies}
        />
      )}
    </>
  );
}
