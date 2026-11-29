"use client";

import { useActionState } from "react";
import { ActionButton } from "@/components/action-button";
import { verifyLedger } from "./ledger-action";

export function LedgerCheck() {
  const [result, action, pending] = useActionState(async () => verifyLedger(), null);
  return (
    <section className="card stack">
      <h2>Audit ledger</h2>
      <form action={action}>
        <ActionButton
          pending={pending}
          failed={result ? !result.valid : false}
          pendingLabel="Verifying"
          successLabel="Ledger intact"
          errorLabel="Integrity failed"
          variant="outline"
          className=""
        >
          Verify ledger integrity
        </ActionButton>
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
