"use client";

import { useActionState } from "react";
import { verifyLedger } from "./ledger-action";

export function LedgerCheck() {
  const [result, action, pending] = useActionState(async () => verifyLedger(), null);
  return (
    <section className="card stack">
      <h2>Audit ledger</h2>
      <form action={action}>
        <button className="button button-outline" disabled={pending}>
          {pending ? "Verifying…" : "Verify ledger integrity"}
        </button>
      </form>
      {result && (
        <p className={result.valid ? "" : "error"} role="status">
          {result.valid
            ? `Ledger intact across ${result.checked} entries.`
            : `Ledger integrity check failed at entry ${result.firstBroken}.`}
        </p>
      )}
    </section>
  );
}
