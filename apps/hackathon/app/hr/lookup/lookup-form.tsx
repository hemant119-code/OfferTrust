"use client";

import { useActionState } from "react";
import { consentScopes, visibilityLabels } from "@/lib/consent";
import { lookupCandidate, requestCandidateAccess } from "./actions";

function RequestForm({ candidateId, existing }: { candidateId: string; existing?: boolean }) {
  const [result, action, pending] = useActionState(requestCandidateAccess.bind(null, candidateId), {});
  if (existing || result.created) return <p role="status">Access request pending.</p>;
  return (
    <form action={action} className="stack">
      <h3>Request access</h3>
      <label>
        Requested scope
        <select name="scope" defaultValue="SUMMARY">
          {consentScopes.map((scope) => (
            <option key={scope} value={scope}>
              {visibilityLabels[scope]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Purpose <input name="purpose" minLength={5} maxLength={200} required />
      </label>
      <button className="button button-outline justify-self-start" disabled={pending}>
        {pending ? "Sending…" : "Send access request"}
      </button>
      {result.error && (
        <p className="error" role="alert">
          {result.error}
        </p>
      )}
    </form>
  );
}

const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function LookupForm() {
  const [result, action, pending] = useActionState(lookupCandidate, {});
  return (
    <>
      <form action={action} className="card stack">
        <label>
          Candidate OfferTrust ID or email <input name="candidate" maxLength={254} required />
        </label>
        <button className="button justify-self-start" disabled={pending}>
          {pending ? "Looking up…" : "Look up candidate"}
        </button>
        {result.error && (
          <p role="alert" className="error">
            {result.error}
          </p>
        )}
      </form>
      {result.candidateId && (
        <section className="card stack">
          <h2>Shared offer information</h2>
          {result.blocked && (
            <p role="alert" className="error">
              This candidate’s account is flagged for manual review.
            </p>
          )}
          <p role="status">
            {result.count === undefined
              ? "This candidate has not shared offer information."
              : `Holds ${result.count} verified active ${result.count === 1 ? "offer" : "offers"}`}
          </p>
          {Boolean(result.rows?.length) && (
            <ul className="data-list">
              {result.rows?.map((row, index) => (
                <li key={row.offerCode ?? index}>
                  <strong>
                    {row.company} · {row.role}
                  </strong>
                  <p>Verified · {row.status.toLowerCase()}</p>
                  {row.ctc !== undefined && row.fixed !== undefined && row.variable !== undefined && (
                    <p>
                      {money.format(row.ctc)} CTC · {money.format(row.fixed)} fixed ·{" "}
                      {money.format(row.variable)} variable
                    </p>
                  )}
                  {row.offerCode && (
                    <a href={`/api/offers/${row.offerCode}/document`} className="underline">
                      Download shared PDF
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
          <RequestForm key={result.candidateId} candidateId={result.candidateId} existing={result.pending} />
        </section>
      )}
    </>
  );
}
