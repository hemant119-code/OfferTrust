"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import ParticleButton, { type ParticleButtonStatus } from "@/components/kokonut/particle-button";

const SUCCESS_MS = 1600;
const ERROR_MS = 3200;

/**
 * Turns a form action's `pending` flag and its outcome into a button status. When `pending` goes from true
 * to false, the button shows success or error for a moment and then returns to idle.
 */
export function useActionStatus(pending: boolean, failed: boolean): ParticleButtonStatus {
  const [settled, setSettled] = useState<"success" | "error" | null>(null);
  const wasPending = useRef(pending);
  useEffect(() => {
    if (wasPending.current && !pending) {
      setSettled(failed ? "error" : "success");
      const timer = setTimeout(() => setSettled(null), failed ? ERROR_MS : SUCCESS_MS);
      wasPending.current = pending;
      return () => clearTimeout(timer);
    }
    wasPending.current = pending;
  }, [pending, failed]);
  if (pending) return "pending";
  return settled ?? "idle";
}

/**
 * Submit button for forms driven by `useActionState`: a spinner while the action runs, a particle burst
 * when it succeeds and a shake when it returns an error.
 */
export function ActionButton({
  pending,
  failed,
  children,
  pendingLabel,
  successLabel = "Done",
  errorLabel = "Try again",
  variant,
  className = "justify-self-start",
}: {
  pending: boolean;
  /** True when the finished action returned an error. */
  failed: boolean;
  children: ReactNode;
  pendingLabel: string;
  successLabel?: string;
  errorLabel?: string;
  variant?: "solid" | "outline";
  className?: string;
}) {
  const status = useActionStatus(pending, failed);
  return (
    <ParticleButton
      type="submit"
      status={status}
      pendingLabel={pendingLabel}
      successLabel={successLabel}
      errorLabel={errorLabel}
      variant={variant}
      className={className}
    >
      {children}
    </ParticleButton>
  );
}
