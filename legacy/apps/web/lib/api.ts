export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api" + path, {...init, cache: "no-store"});
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = typeof body?.detail === "string" ? body.detail : null;
    throw new ApiError(response.status, detail ?? (response.status === 422
      ? "Check the values you entered and try again."
      : "The request could not be completed. Please try again."));
  }
  return response.json() as Promise<T>;
}

export const json = (body: unknown, csrf?: string): RequestInit => ({
  method: "POST",
  headers: {"Content-Type": "application/json", ...(csrf ? {"X-CSRF-Token": csrf} : {})},
  body: JSON.stringify(body),
});

export type Account = {email: string; role: string; csrf: string; mfa: boolean};

export function offerReference(value: string): string | null {
  const reference = value.trim().match(/(?:^|\/v\/)([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:#[\w-]+)?\/?$/i);
  return reference?.[1].toLowerCase() ?? null;
}
