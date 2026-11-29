"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import Loader from "@/components/kokonut/loader";
import { RiskSummary } from "@/components/risk-summary";
import { checkPdf } from "./actions";

export function PdfCheck() {
  const [state, action, pending] = useActionState(checkPdf, {});
  return (
    <section className="card stack">
      <h2>Check a PDF</h2>
      <p>Compare a signed letter with its recorded PDF, or review risk signals in an unsigned letter.</p>
      <form action={action} className="stack">
        <label>
          Offer letter PDF
          <input name="letter" type="file" accept="application/pdf,.pdf" required />
        </label>
        <small>Text-based PDFs up to 4 MB.</small>
        <ActionButton
          pending={pending}
          failed={Boolean(state.error)}
          pendingLabel="Checking PDF"
          successLabel="Checked"
        >
          Check PDF
        </ActionButton>
      </form>
      {pending && (
        <Loader size="sm" title="Checking the PDF" subtitle="Reading text and comparing signatures" />
      )}
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      {state.risk && (
        <div className="stack" role="status">
          <strong>{state.record?.status ?? "Unverified"}</strong>
          {state.record?.status === "Verified" && (
            <Link className="underline" href={`/verify/${state.record.code}`}>
              View verified record {state.record.code}
            </Link>
          )}
          {state.record?.status !== "Verified" && <RiskSummary {...state.risk} />}
        </div>
      )}
    </section>
  );
}
