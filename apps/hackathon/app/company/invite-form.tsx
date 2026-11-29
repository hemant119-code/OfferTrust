"use client";

import { useActionState } from "react";
import { ActionButton } from "@/components/action-button";
import { inviteRecruiter } from "./actions";

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteRecruiter, {});
  return (
    <section className="card stack">
      <h2>Invite a recruiter</h2>
      <form action={action} className="stack">
        <label>
          Company email <input name="email" type="email" maxLength={254} required />
        </label>
        <ActionButton
          pending={pending}
          failed={Boolean(state.error)}
          pendingLabel="Creating link"
          successLabel="Link created"
        >
          Create invitation
        </ActionButton>
      </form>
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      {/* Always rendered, so screen readers announce the link when it appears (WCAG 4.1.3). */}
      <div role="status" aria-live="polite">
        {state.url && <p>Invitation link created.</p>}
      </div>
      {state.url && (
        <label>
          Send this single-use link to the recruiter. It expires in 24 hours.
          <input type="text" value={state.url} readOnly onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </section>
  );
}
